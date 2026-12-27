import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Keypair } from "@stellar/stellar-sdk/base";
import { NETWORK } from "./core/deployments.ts";
import { UserError } from "./core/user-error.ts";
import { loadSigner } from "./signer.ts";

test("signs with the key of the environment variable", async () => {
  const keypair = Keypair.random();
  const signer = await loadSigner({ STELLAR_SECRET_KEY: keypair.secret() });
  assert.equal(signer.address, keypair.publicKey());
});

test("never repeats a value that may be a secret", async () => {
  const secret = Keypair.random().secret();
  for (const env of [
    { STELLAR_SECRET_KEY: secret.slice(1) },
    { STELLAR_SECRET_KEY: secret, STELLAR_IDENTITY: "me" },
    { STELLAR_IDENTITY: secret },
    { STELLAR_IDENTITY: "twelve words of a seed phrase" },
    {},
  ]) {
    await assert.rejects(loadSigner(env), (error) => {
      assert.ok(error instanceof UserError);
      assert.ok(!error.message.includes(secret.slice(1)));
      return true;
    });
  }
});

const ADDRESS = Keypair.random().publicKey();

/**
 * Makes `script` the only `stellar` that can be found: the real one, and the
 * identities it holds, stay out of reach.
 *
 * @param script - in shell. `$0.log` is what {@link log} reads.
 */
function installStellar(t: TestContext, script: string | null) {
  const folder = mkdtempSync(join(tmpdir(), "bumptip-stellar-"));
  const command = join(folder, "stellar");
  if (script !== null) {
    writeFileSync(command, `#!/bin/sh\n${script}\n`);
    chmodSync(command, 0o755);
  }
  const { PATH } = process.env;
  process.env["PATH"] = folder;
  t.after(() => {
    process.env["PATH"] = PATH;
    rmSync(folder, { recursive: true });
  });
  return { log: () => (existsSync(`${command}.log`) ? readFileSync(`${command}.log`, "utf8") : "") };
}

/** Writes down each argument on its line, then what it is given to sign. */
const WORKING = `
printf '%s\\n' "$@" >> "$0.log"
case "$1 $2" in
  "keys address") echo "${ADDRESS}" ;;
  "tx sign") /bin/cat >> "$0.log"; echo "signed envelope" ;;
  *) exit 1 ;;
esac`;

test("has the stellar CLI sign for testnet with the chosen identity", async (t) => {
  const { log } = installStellar(t, WORKING);
  const signer = await loadSigner({ STELLAR_IDENTITY: "my-key" });
  assert.equal(signer.address, ADDRESS);
  assert.deepEqual(log().split("\n"), ["keys", "address", "my-key", ""]);

  assert.equal(await signer.sign("envelope"), "signed envelope");
  assert.deepEqual(log().split("\n").slice(3), [
    ...["tx", "sign", "--quiet", "--sign-with-key", "my-key"],
    ...["--rpc-url", NETWORK.rpcUrl, "--network-passphrase", NETWORK.passphrase],
    "envelope",
  ]);
});

test("never gives the stellar CLI something that is not the name of an identity", async (t) => {
  const { log } = installStellar(t, WORKING);
  for (const identity of ["--help", "../key", "two words", "a".repeat(51), Keypair.random().secret()]) {
    await assert.rejects(loadSigner({ STELLAR_IDENTITY: identity }), (error) => {
      assert.ok(error instanceof UserError);
      assert.match(error.message, /not the name of a stellar CLI identity/);
      assert.ok(!error.message.includes(identity));
      return true;
    });
  }
  assert.equal(log(), "");
});

test("explains an identity that the stellar CLI does not know, without repeating what it says", async (t) => {
  installStellar(t, 'echo "no identity named $3" >&2; exit 1');
  await assert.rejects(loadSigner({ STELLAR_IDENTITY: "my-key" }), (error) => {
    assert.ok(error instanceof UserError);
    assert.match(error.message, /could not use the identity/);
    assert.ok(!error.message.includes("my-key"));
    return true;
  });
});

test("gives no signature when the stellar CLI refuses to sign", async (t) => {
  // It stops before reading a transaction larger than what the system holds for it.
  installStellar(t, `[ "$1" = keys ] && echo "${ADDRESS}" || { echo "half an envelope"; exit 1; }`);
  const signer = await loadSigner({ STELLAR_IDENTITY: "my-key" });
  await assert.rejects(signer.sign("A".repeat(1_000_000)), /could not use the identity/);
});

test("says how to get the stellar CLI when it is not installed", async (t) => {
  installStellar(t, null);
  await assert.rejects(loadSigner({ STELLAR_IDENTITY: "my-key" }), /which is not installed: https:/);
});
