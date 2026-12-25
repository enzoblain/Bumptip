import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair } from "@stellar/stellar-sdk/base";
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
