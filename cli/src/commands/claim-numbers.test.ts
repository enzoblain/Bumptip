/** Which numbers the commands choose, submit and refuse: "Claim numbers" in docs/contract.md. */
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";
import type { Answers } from "../../test-registry/registry.ts";
import { ALICE, BOB, NAME, registryWith, setUp, version } from "../../test/command-context.ts";
import type { StandingClaim } from "../core/contract-values.ts";
import { ConnectionError, UserError } from "../core/user-error.ts";
import { claim } from "./claim.ts";
import { verify } from "./verify.ts";

const LARGEST = Number.MAX_SAFE_INTEGER;
const standingAt = (sequence: number, payout: string): StandingClaim => ({ sequence, payout, releaseAt: 0 });

/** A registry whose claims were all removed: npm still lists their numbers and dates. */
function withRemoved(...claims: string[]): Answers {
  const answers = structuredClone(registryWith(...claims));
  for (const body of Object.values(answers)) {
    if (typeof body === "string" || !("versions" in body)) continue;
    for (const removed of claims) delete (body.versions as Record<string, unknown>)[removed];
  }
  return answers;
}

/** Runs `claim --to` for Alice and returns what it printed. */
async function prepare(
  published: string[] | Answers,
  standing: StandingClaim | null = null,
): Promise<string> {
  const answers = Array.isArray(published) ? registryWith(...published) : published;
  const { context, submitted, output } = setUp(answers, standing);
  await claim(context, NAME, ALICE);
  assert.deepEqual(submitted, []);
  rmSync(/Files +(\S+)/.exec(output())![1]!, { recursive: true });
  return output();
}

test("claim --to ignores numbers out of reach and gives the exact version to submit", async () => {
  const output = await prepare([version(LARGEST, BOB)], standingAt(3, BOB));
  assert.match(output, new RegExp(`Version  ${version(4, ALICE)}`));
  assert.ok(output.includes(`2. Then submit it: \`npx --no bumptip claim ${NAME}@${version(4, ALICE)} --test-data\``));
  assert.doesNotMatch(output, /could then replace it/);
});

test("claim --to goes above what a thief published, or says that it cannot", async () => {
  const above = await prepare([version(5, BOB), version(60, BOB)]);
  assert.match(above, new RegExp(`Version  ${version(61, ALICE)}`));

  const threatened = await prepare([version(60, BOB), version(150, BOB)]);
  assert.match(threatened, new RegExp(`Version  ${version(100, ALICE)}`));
  assert.match(threatened, new RegExp(`replace it with claim 150, published before, which pays ${BOB}`));
});

test("claim --to does not offer a published claim that is out of reach", async () => {
  assert.doesNotMatch(await prepare([version(101, ALICE)]), /already published/);
  assert.match(await prepare([version(100, ALICE)]), /Claim 100 is already published/);
});

test("claim --to does not offer a published claim that a thief's could replace", async () => {
  const output = await prepare([version(1, ALICE), version(50, BOB)]);
  assert.doesNotMatch(output, /already published/);
  assert.match(output, new RegExp(`Version  ${version(51, ALICE)}`));
});

test("claim --to takes a thief's number for the owner's address", async () => {
  const thief = Array.from({ length: 100 }, (_, index) => version(8 + index, BOB));
  for (const published of [thief, withRemoved(...thief)]) {
    const output = await prepare(published, standingAt(7, BOB));
    assert.match(output, new RegExp(`Version  ${version(107, ALICE)}`));
    assert.match(output, /Claim 107 was also published for another address\. If someone submits that one first/);
    assert.doesNotMatch(output, /could then replace it/);
  }
});

test("claim --to counts the versions that were removed from npm", async () => {
  const output = await prepare(withRemoved(version(60, BOB), version(150, BOB)));
  assert.match(output, new RegExp(`Version  ${version(100, ALICE)}`));
  assert.match(output, /replace it with claim 150, published before/);
});

test("claim --to explains how to go on when the address used every number", async () => {
  const own = Array.from({ length: 100 }, (_, index) => version(8 + index, ALICE));
  const refused = async (answers: Answers) => {
    let message = "";
    await assert.rejects(claim(setUp(answers, standingAt(7, BOB)).context, NAME, ALICE), (error: Error) => {
      message = error.message;
      return true;
    });
    assert.match(message, /already used every number that the contract accepts .* from 8 to 107/);
    return message;
  };
  assert.ok((await refused(registryWith(...own))).includes(`claim ${NAME}@${version(107, ALICE)}`));
  assert.match(await refused(withRemoved(...own)), /for another address of yours/);
});

test("claim never chooses between different addresses", async () => {
  const cases: [string[], StandingClaim | null][] = [
    [[version(1, ALICE), version(2, BOB)], null],
    // Only one can be submitted, but the other can be the owner's.
    [[version(1, ALICE), version(LARGEST, BOB)], null],
    // The only new one would replace someone else's claim.
    [[version(1, ALICE), version(2, BOB)], standingAt(1, ALICE)],
    // The owner's is stale, the new one is the thief's.
    [[version(3, ALICE), version(6, BOB)], standingAt(5, BOB)],
  ];
  for (const [published, standing] of cases) {
    const { context, submitted } = setUp(registryWith(...published), standing);
    context.loadSigner = () => assert.fail("asked for a signer");
    await assert.rejects(claim(context, NAME), ({ message }: Error) => {
      assert.match(message, /pay different addresses/);
      return message.includes(ALICE) && message.includes(BOB);
    });
    assert.deepEqual(submitted, []);
  }
});

test("claim lists each address with its command, or why it has none", async () => {
  const published = registryWith(version(1, ALICE), version(3, BOB), version(4, BOB), version(500, BOB));
  await assert.rejects(claim(setUp(published, standingAt(1, ALICE)).context, NAME), ({ message }: Error) => {
    assert.deepEqual(message.split("\n").slice(1), [
      `  ${ALICE}, claim 1: it stands now`,
      `  ${BOB}, claim 4: \`npx --no bumptip claim ${NAME}@${version(4, BOB)} --test-data\``,
    ]);
    return true;
  });
  const far = setUp(registryWith(version(1, ALICE), version(500, BOB)));
  await assert.rejects(claim(far.context, NAME), new RegExp(`${BOB}, claim 500: refused now, .* from 0 to 100\\. If it is yours, .*claim ${NAME} --to ${BOB} --test-data`));
});

test("claim submits the version it is told to, even with other addresses around", async () => {
  const { context, submitted } = setUp(registryWith(version(1, ALICE), version(2, BOB), version(LARGEST, BOB)));
  await claim(context, `${NAME}@${version(1, ALICE)}`);
  assert.deepEqual(submitted.map((proof) => proof.version), [version(1, ALICE)]);
});

test("claim does not take a number for the claim that stands when the address differs", async () => {
  const { context, submitted } = setUp(registryWith(version(7, ALICE)), standingAt(7, BOB));
  await assert.rejects(
    claim(context, `${NAME}@${version(7, ALICE)}`),
    new RegExp(`already has claim 7, which pays ${BOB}`),
  );
  assert.deepEqual(submitted, []);
});

test("claim refuses a version out of reach before it asks for a signature", async () => {
  for (const argument of [NAME, `${NAME}@${version(108, ALICE)}`]) {
    const { context, submitted } = setUp(registryWith(version(108, ALICE)), standingAt(7, ALICE));
    context.loadSigner = () => assert.fail("asked for a signer");
    await assert.rejects(
      claim(context, argument),
      /after claim 7, it only accepts numbers from 8 to 107\. Nothing was sent/,
    );
    assert.deepEqual(submitted, []);
  }
  const first = setUp(registryWith(version(101, ALICE)));
  await assert.rejects(claim(first.context, NAME), /for a first claim, it only accepts numbers from 0 to 100/);

  const edge = setUp(registryWith(version(107, ALICE)), standingAt(7, ALICE));
  await claim(edge.context, NAME);
  assert.equal(edge.submitted.length, 1);
});

test("verify says what the contract would do with the number", async () => {
  const result = async (sequence: number, standing: StandingClaim | null) => {
    const { context, output } = setUp(registryWith(version(sequence, ALICE)), standing);
    assert.equal(await verify(context, NAME), true);
    return output().split("\n").at(-1)!;
  };
  assert.equal(
    await result(2, null),
    `Result: valid claim. Anyone can submit it with \`npx --no bumptip claim ${NAME}@${version(2, ALICE)} --test-data\`.`,
  );
  assert.match(await result(2, standingAt(2, ALICE)), /the one that stands/);
  assert.match(await result(2, standingAt(3, ALICE)), /too old to be submitted: .* from 4 to 103 now/);
  assert.match(await result(LARGEST, null), /too large to be submitted: .* from 0 to 100 now/);
});

test("verify looks at a claim that can be submitted, and tells that others pay someone else", async () => {
  const { context, output } = setUp(registryWith(version(1, ALICE), version(LARGEST, BOB)));
  assert.equal(await verify(context, NAME), true);
  assert.match(output(), new RegExp(`number 1, pays ${ALICE}`));
  assert.match(output(), /note {2}Others: claims of this package pay different addresses/);
});

test("verify checks npm's part even when the contract cannot be read", async () => {
  const { context, output } = setUp(registryWith(version(1, ALICE)));
  context.escrow.getClaim = async () => {
    throw new ConnectionError("No answer.");
  };
  assert.equal(await verify(context, NAME), true);
  assert.match(output(), /ok {4}Signature/);
  assert.match(output(), /Result: valid claim\. The contract could not be read/);

  const keyless = setUp(registryWith(version(1, ALICE)));
  keyless.context.escrow.npmKey = async () => {
    throw new UserError("Not a testnet server.");
  };
  assert.equal(await verify(keyless.context, NAME), true);
  assert.match(keyless.output(), /ok {4}Signature/);
  assert.match(keyless.output(), /Result: valid claim\. The contract's key could not be read/);
  assert.doesNotMatch(keyless.output(), /note {2}Key|can submit it/);
});
