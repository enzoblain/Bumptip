import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { emptyRegistry, publish, type Answers } from "../../test-registry/registry.ts";
import { ALICE, BOB, NAME, registryWith, setUp, tarball, version } from "../../test/command-context.ts";
import { fromHex, utf8 } from "../core/bytes.ts";
import type { StandingClaim } from "../core/contract-values.ts";
import { TEST_DEPLOYMENT, TOKENS } from "../core/deployments.ts";
import { isValidProof, signedMessage } from "../core/signature.ts";
import { UnconfirmedError, UserError } from "../core/user-error.ts";
import { REAL, TEST } from "../mode.ts";
import { writeClaimFolder } from "./claim-folder.ts";
import { claim } from "./claim.ts";
import { release } from "./release.ts";
import { verify } from "./verify.ts";

/** The same registry under another package name: its signatures cover the first one. */
function forge(answers: Answers): Answers {
  return JSON.parse(JSON.stringify(answers).replaceAll("example", "examplf")) as Answers;
}
const FORGED = "@bumptip/examplf";

test("verify tells a normal version from a claim", async () => {
  const normal = setUp(registryWith());
  assert.equal(await verify(normal.context, NAME), true);
  assert.match(normal.output(), /authentic version, not a claim/);

  const claimed = setUp(registryWith(version(1, ALICE), version(2, BOB)));
  assert.equal(await verify(claimed.context, NAME), true);
  assert.match(claimed.output(), new RegExp(`number 2, pays ${BOB}`));
});

test("verify fails on a signature that does not cover the version", async () => {
  for (const claims of [[], [version(1, ALICE)]]) {
    const { context, output } = setUp(forge(registryWith(...claims)));
    assert.equal(await verify(context, FORGED), false);
    assert.match(output(), /FAIL {2}Signature: Invalid registry signature.*Do not trust this version/);
    assert.doesNotMatch(output(), /ok {4}Signature|Result: (?:valid|authentic)/);
    assert.match(output(), /Result: at least one check failed/);
  }
});

test("verify fails on a malformed claim and on a changed file", async () => {
  const malformed = version(1, `${ALICE.slice(0, -1)}A`);
  const badClaim = setUp(registryWith(malformed));
  assert.equal(await verify(badClaim.context, `${NAME}@${malformed}`), false);
  assert.match(badClaim.output(), /FAIL {2}Claim: malformed/);

  const answers = registryWith();
  const file = Object.keys(answers).find((url) => url.endsWith(".tgz"))!;
  const changed = setUp({ ...answers, [file]: "AAAA" });
  assert.equal(await verify(changed.context, NAME), false);
  assert.match(changed.output(), /FAIL {2}Contents/);
});

test("verify notes a key that the contract does not have, and a claim tagged `latest`", async () => {
  const plain = setUp(registryWith(version(1, ALICE)));
  await verify(plain.context, NAME);
  assert.doesNotMatch(plain.output(), /note/);

  const rotated = setUp(registryWith(version(1, ALICE)));
  rotated.context.escrow.npmKey = async () => new Uint8Array(65);
  assert.equal(await verify(rotated.context, NAME), true);
  assert.match(rotated.output(), /note {2}Key: it is not the one the Bumptip contract uses now/);
  assert.match(rotated.output(), /Result: valid claim, but the contract does not use the key that signed it/);
  assert.doesNotMatch(rotated.output(), /can submit it/);

  const claimed = { name: NAME, version: version(2, ALICE), tag: "latest", tarball };
  const tagged = setUp(publish(registryWith(), claimed));
  assert.equal(await verify(tagged.context, NAME), true);
  assert.match(tagged.output(), /note {2}Tag: `latest` points to this claim/);
});

test("claim prepares a version above every number ever used, without submitting", async () => {
  const standing = { sequence: 7, payout: BOB, releaseAt: 0 };
  const { context, submitted, output } = setUp(registryWith(version(3, BOB)), standing);
  await claim(context, NAME, ALICE);

  const folder = /Files +(\S+)/.exec(output())![1]!;
  const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  assert.equal(manifest.name, NAME);
  assert.equal(manifest.version, version(8, ALICE));
  assert.equal(manifest.scripts, undefined);
  assert.ok(existsSync(join(folder, "README.md")));
  assert.deepEqual(submitted, []);
  rmSync(folder, { recursive: true });
});

test("claim --to prepares a larger number even when a published claim pays that address", async () => {
  const recorded = { sequence: 1, payout: ALICE, releaseAt: 0 };
  const cases: [string[], StandingClaim | null, number][] = [
    [[version(1, BOB)], null, 2],
    // Two claims share a number, and the contract has the other one.
    [[version(1, ALICE), version(1, BOB)], recorded, 2],
    [[version(2, BOB)], { ...recorded, sequence: 2, payout: BOB }, 3],
  ];
  for (const [published, standing, expected] of cases) {
    const { context, submitted, output } = setUp(registryWith(...published), standing);
    // A key the contract no longer uses must not matter either.
    context.escrow.npmKey = async () => new Uint8Array(65);
    context.loadSigner = () => assert.fail("asked for a signer");
    await claim(context, NAME, BOB);
    assert.match(output(), new RegExp(`Version  ${version(expected, BOB)}`));
    assert.deepEqual(submitted, []);
    rmSync(/Files +(\S+)/.exec(output())![1]!, { recursive: true });
  }
});

test("claim --to says what the new claim would change, only when it does", async () => {
  const prepare = async (answers: Answers, standing: StandingClaim | null, exists: boolean) => {
    const { context, output } = setUp(answers, standing);
    context.escrow.accountExists = async () => exists;
    await claim(context, NAME, ALICE);
    rmSync(/Files +(\S+)/.exec(output())![1]!, { recursive: true });
    return output();
  };
  const notes = [
    /Claim 2 is already published and pays the same address/,
    new RegExp(`It will replace claim 1, which pays ${BOB}`),
    /This account does not exist on testnet yet/,
    /Your `stellar` tag points to 2\.0\.0/,
  ];
  const nothing = await prepare(registryWith(), null, true);
  for (const note of notes) assert.doesNotMatch(nothing, note);

  const published = registryWith(version(2, ALICE));
  const moved = publish(published, { name: NAME, version: "2.0.0", tag: "stellar", tarball });
  const all = await prepare(moved, { sequence: 1, payout: BOB, releaseAt: 0 }, false);
  for (const note of notes) assert.match(all, note);
  // The tag of an earlier claim is there to be moved.
  assert.doesNotMatch(await prepare(published, null, true), /tag points to/);
});

test("only a folder prepared for npm can be published there", async () => {
  const read = async (isTest: boolean) => {
    const folder = await writeClaimFolder(NAME, { sequence: 1, address: ALICE }, isTest);
    const files = {
      manifest: JSON.parse(readFileSync(join(folder, "package.json"), "utf8")),
      readme: readFileSync(join(folder, "README.md"), "utf8"),
    };
    rmSync(folder, { recursive: true });
    return files;
  };
  const fake = await read(true);
  assert.equal(fake.manifest.private, true);
  assert.equal(fake.manifest.publishConfig, undefined);
  assert.match(fake.manifest.description, /TEST DATA/);
  assert.match(fake.readme, /TEST DATA/);

  const real = await read(false);
  assert.equal(real.manifest.private, undefined);
  assert.equal(real.manifest.publishConfig.tag, "stellar");
  assert.doesNotMatch(real.manifest.description + real.readme, /TEST DATA/);
});

test("claim --to prints a publication that leaves `latest` alone", async () => {
  const { context, output } = setUp(registryWith());
  // As for npm, but with the packages of the fake registry.
  context.mode = { ...REAL, registry: context.mode.registry };
  await claim(context, NAME, ALICE);
  const folder = /Files +(\S+)/.exec(output())![1]!;
  rmSync(folder, { recursive: true });
  const command = output().split("\n").find((line) => line.includes("npm publish"));
  assert.equal(command?.trim(), `npm publish ${folder} --tag stellar`);
});

test("claim refuses a wrong address", async () => {
  const mistyped = setUp(registryWith());
  await assert.rejects(claim(mistyped.context, NAME, `${ALICE.slice(0, -1)}A`), UserError);
});

test("claim submits the published claim with the largest number", async () => {
  const { context, submitted } = setUp(registryWith(version(1, BOB), version(2, BOB)));
  await claim(context, NAME);
  assert.deepEqual(submitted.map((proof) => proof.version), [version(2, BOB)]);
  assert.equal(submitted[0]!.signature.length, 64);
});

test("claim never submits what the contract would refuse", async () => {
  const twins = setUp(registryWith(version(1, ALICE), version(1, BOB)));
  await assert.rejects(claim(twins.context, NAME), /different addresses/);
  // One of the twins stands: the other has the same number, so the contract is done with both.
  const settled = setUp(registryWith(version(1, ALICE), version(1, BOB)), { sequence: 1, payout: BOB, releaseAt: 0 });
  await claim(settled.context, NAME);
  assert.match(settled.output(), /already recorded/);

  const replaced = { sequence: 2, payout: BOB, releaseAt: 0 };
  const stale = setUp(registryWith(version(1, ALICE)), replaced);
  await assert.rejects(claim(stale.context, NAME), /already has claim 2/);

  const recorded = setUp(registryWith(version(2, BOB)), replaced);
  await claim(recorded.context, NAME);
  assert.match(recorded.output(), /already recorded/);

  const rotated = setUp(registryWith(version(1, ALICE)));
  rotated.context.escrow.npmKey = async () => new Uint8Array(65);
  await assert.rejects(claim(rotated.context, NAME), /key the contract does not use/);

  // The signed name is another package's: the registry copied its signature.
  const stolen = setUp(forge(registryWith(version(1, ALICE))));
  await assert.rejects(claim(stolen.context, FORGED), /Invalid registry signature/);

  for (const { submitted } of [twins, settled, stale, recorded, rotated, stolen]) {
    assert.deepEqual(submitted, []);
  }
});

test("release waits for the delay, then sends each token that has money", async () => {
  const early = setUp({}, { sequence: 1, payout: ALICE, releaseAt: 4_000_000_000 }, 5n);
  assert.equal(await release(early.context, NAME), false);
  assert.deepEqual(early.released, []);

  const ready = setUp({}, { sequence: 1, payout: ALICE, releaseAt: 1 }, 40_000_000n);
  assert.equal(await release(ready.context, NAME), true);
  assert.deepEqual(ready.released, [TOKENS[0]!.contractId]);
  assert.match(ready.output(), /Sent 4 XLM/);

  await assert.rejects(release(setUp({}).context, NAME), /Nobody has claimed/);
});

test("claim submits the version it is given, if it is a published claim", async () => {
  const { context, submitted } = setUp(registryWith(version(1, ALICE), version(2, BOB)));
  await claim(context, `${NAME}@${version(1, ALICE)}`);
  assert.deepEqual(submitted.map((proof) => proof.version), [version(1, ALICE)]);

  await assert.rejects(claim(context, `${NAME}@1.0.0`), /is not a published claim/);
  await assert.rejects(claim(setUp(registryWith()).context, NAME), /has no published claim/);
  assert.equal(submitted.length, 1);
});

test("every command says when a package or a version is not in the registry", async () => {
  const { context } = setUp(registryWith());
  await assert.rejects(verify(context, "missing"), /missing is not on https:/);
  await assert.rejects(claim(context, "missing"), /missing is not on https:/);
  await assert.rejects(verify(context, `${NAME}@9.9.9`), /@9\.9\.9 is not published/);
});

test("release sends the other tokens when an account refuses one, and reports it", async () => {
  const { context, output } = setUp({}, { sequence: 1, payout: ALICE, releaseAt: 1 });
  context.escrow.balance = async () => 10_000_000n;
  const asked: string[] = [];
  context.escrow.release = async (_signer, _name, token) => {
    asked.push(token);
    if (asked.length === 1) throw new UserError("no trustline");
    return { hash: "hash", value: 10_000_000n };
  };
  assert.equal(await release(context, NAME), false);
  assert.deepEqual(asked, TOKENS.map(({ contractId }) => contractId));
  assert.match(output(), /Could not send the XLM: no trustline\nSent 1 USDC to G/);
});

test("release stops at a lost answer, and does not say that the money was not sent", async () => {
  const { context, output } = setUp({}, { sequence: 1, payout: ALICE, releaseAt: 1 });
  context.escrow.balance = async () => 10_000_000n;
  const asked: string[] = [];
  context.escrow.release = async (_signer, _name, token) => {
    asked.push(token);
    throw new UnconfirmedError("Transaction abc is not confirmed yet.", "abc", 0);
  };
  assert.equal(await release(context, NAME), false);
  assert.deepEqual(asked, [TOKENS[0]!.contractId]);
  assert.match(output(), /(^|\n)Transaction abc is not confirmed yet\.$/);
  assert.doesNotMatch(output(), /Could not send/);
});

test("release asks for no signature when nothing waits", async () => {
  const { context, output } = setUp({}, { sequence: 1, payout: ALICE, releaseAt: 1 });
  context.loadSigner = () => assert.fail("asked for a signer");
  assert.equal(await release(context, NAME), true);
  assert.match(output(), /There is no XLM or USDC to send/);
});

/** The version that npm shows while it checks a new package. It stays in the list afterwards. */
const STAGE = { name: NAME, version: "0.0.0-stage", tag: "latest", tarball };

test("npm's temporary version is an ordinary one, even as `latest`", async () => {
  const staged = publish(emptyRegistry(), STAGE);
  const checked = setUp(staged);
  assert.equal(await verify(checked.context, NAME), true);
  assert.match(checked.output(), /@0\.0\.0-stage\n[^]*authentic version, not a claim/);
  await assert.rejects(claim(setUp(staged).context, NAME), /has no published claim/);

  // Once a claim is published, it is the one that counts.
  const { context, submitted } = setUp(publish(staged, { ...STAGE, version: version(1, ALICE), tag: "stellar" }));
  await claim(context, NAME);
  assert.deepEqual(submitted.map((proof) => proof.version), [version(1, ALICE)]);
});

test("claim submits the signature that the contract's key made, among several", async () => {
  const answers = registryWith(version(1, ALICE));
  // The same version, first signed with another key of the registry, as during a change of key.
  const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const [listUrl, packageUrl] = [`${TEST.registry.url}/-/npm/v1/keys`, `${TEST.registry.url}/${encodeURIComponent(NAME)}`];
  const both = structuredClone(answers) as { [url: string]: any };
  const key = other.publicKey.export({ format: "der", type: "spki" }).toString("base64");
  both[listUrl].keys.unshift({ ...both[listUrl].keys[0], keyid: "SHA256:other", key });
  const { dist } = both[packageUrl].versions[version(1, ALICE)];
  const message = Buffer.from(signedMessage(NAME, version(1, ALICE), dist.integrity));
  dist.signatures.unshift({ keyid: "SHA256:other", sig: sign("sha256", message, other.privateKey).toString("base64") });

  const { context, submitted } = setUp(both);
  await claim(context, NAME);
  const [proof] = submitted;
  const publicKey = fromHex(TEST_DEPLOYMENT.registryPublicKey);
  const signed = utf8(signedMessage(proof!.package, proof!.version, proof!.integrity));
  assert.ok(await isValidProof({ publicKey, message: signed, signature: proof!.signature }));
  const checked = setUp(both);
  assert.equal(await verify(checked.context, NAME), true);
  assert.doesNotMatch(checked.output(), /note {2}Key/);

  // The contract took the other key after its deployment.
  const rotated = setUp(both);
  rotated.context.escrow.npmKey = async () =>
    new Uint8Array(other.publicKey.export({ format: "der", type: "spki" }).subarray(-65));
  assert.equal(await verify(rotated.context, NAME), true);
  assert.match(rotated.output(), /ok {4}Signature: .*\(key SHA256:other\)/);
  assert.doesNotMatch(rotated.output(), /note {2}Key/);
  assert.match(rotated.output(), /Anyone can submit it/);
});
