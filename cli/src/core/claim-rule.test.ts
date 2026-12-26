import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import examples from "../../../contracts/claims.json" with { type: "json" };
import {
  acceptedNumbers,
  chooseNumber,
  competingAddresses,
  describeAccepted,
  MAX_CLAIM_STEP,
  pickClaim,
  placeNumber,
} from "./claim-rule.ts";
import { parseClaimVersion } from "./claim-version.ts";

const LIMITS = readFileSync(new URL("../../../soroban/src/limits.rs", import.meta.url), "utf8");
const LARGEST = Number.MAX_SAFE_INTEGER;
const [OWNER, THIEF] = ["owner", "thief"];
const standingAt = (sequence: number, payout = OWNER) => ({ sequence, payout, releaseAt: 0 });
/** Published claims, the largest number first. */
const claims = (...list: [number, string][]) =>
  list
    .map(([sequence, address]) => ({ sequence, address, version: `${sequence}.${address}` }))
    .sort((a, b) => b.sequence - a.sequence);
/** Claims of the thief for `count` numbers in a row. */
const hoard = (first: number, count: number) =>
  claims(...Array.from({ length: count }, (_, index): [number, string] => [first + index, THIEF]));

test("has the same limit as the contract", () => {
  const [, limit] = /^pub const MAX_CLAIM_STEP: u64 = (\d+);$/m.exec(LIMITS)!;
  assert.equal(MAX_CLAIM_STEP, Number(limit));
});

test("places a number as the contract does", () => {
  const place = (numbers: number[], standing: ReturnType<typeof standingAt> | null) =>
    numbers.map((sequence) => placeNumber(sequence, standing)).join();
  assert.equal(place([0, 1, 100], null), "accepted,accepted,accepted");
  assert.equal(place([101, LARGEST], null), "out-of-reach,out-of-reach");
  assert.equal(place([6, 7], standingAt(7)), "stale,stale");
  assert.equal(place([8, 107], standingAt(7)), "accepted,accepted");
  assert.equal(place([108, LARGEST], standingAt(7)), "out-of-reach,out-of-reach");
  assert.equal(place([0], standingAt(0)), "stale");
  assert.equal(describeAccepted(null), "from 0 to 100");
  assert.equal(describeAccepted(standingAt(7)), "from 8 to 107");
  assert.equal(acceptedNumbers(standingAt(LARGEST - 1)).last, LARGEST);
});

test("agrees with the contract on the shared examples", () => {
  for (const { package: name, sequence } of examples.claims) {
    const earlier = examples.claims.find((claim) => claim.package === name && claim.sequence === sequence - 1);
    assert.equal(placeNumber(sequence, earlier ? standingAt(earlier.sequence) : null), "accepted");
  }
  for (const { version } of examples.formatOnly) {
    assert.equal(placeNumber(parseClaimVersion(version)!.sequence, null), "out-of-reach");
  }
});

test("picks a claim that can be submitted before one that cannot", () => {
  const published = claims([1, OWNER], [4, OWNER], [LARGEST, THIEF]);
  assert.equal(pickClaim(published, null)?.sequence, 4);
  assert.equal(pickClaim(published, standingAt(4))?.sequence, 4);
  assert.equal(pickClaim(published, standingAt(5))?.sequence, LARGEST);
  assert.equal(pickClaim([], null), undefined);
});

test("every address competes while a claim can be submitted", () => {
  const compete = (list: [number, string][], standing: number | null) =>
    competingAddresses(claims(...list), standing === null ? null : standingAt(standing));
  assert.deepEqual(compete([[2, OWNER], [3, OWNER]], 2), [OWNER]);
  // The stale one can be the owner's: it counts too.
  assert.deepEqual(compete([[1, THIEF], [2, OWNER], [3, OWNER]], 2), [OWNER, THIEF]);
  assert.deepEqual(compete([[1, OWNER], [2, THIEF]], 1), [OWNER, THIEF]);
  assert.deepEqual(compete([[1, OWNER], [LARGEST, THIEF]], null), [THIEF, OWNER]);
  assert.deepEqual(compete([[1, THIEF]], 2), []);
});

test("chooses an unused number that no version can replace", () => {
  const choose = (used: [number, string][], standing: number | null = null) =>
    chooseNumber(claims(...used), standing === null ? null : standingAt(standing, THIEF), OWNER);
  assert.equal(choose([]), 1);
  assert.equal(choose([], 0), 1);
  assert.equal(choose([], 7), 8);
  // Out of reach: ignored.
  assert.equal(choose([[LARGEST, THIEF]]), 1);
  assert.equal(choose([[LARGEST, THIEF], [9, THIEF]], 7), 10);
  // Above the owner's own versions too: submitting one would restart the delay.
  assert.equal(choose([[20, OWNER], [30, THIEF]]), 31);
  // Above 95, the thief's 190 is in reach: better below, where only the owner's version is.
  assert.equal(choose([[95, OWNER], [190, THIEF]]), 1);
  // No number is safe: the largest leaves the fewest above it.
  assert.equal(choose([[50, THIEF], [110, THIEF]]), 100);
  // Exactly 100 above is still in reach.
  assert.equal(choose([[101, THIEF]]), 100);
});

test("shares a number with another address rather than stay below it", () => {
  // Every number below 107 leaves the thief's 107 above it.
  assert.equal(chooseNumber(hoard(8, 100), standingAt(7, THIEF), OWNER), 107);
  assert.equal(chooseNumber(hoard(9, 99), standingAt(7, THIEF), OWNER), 107);
  assert.equal(chooseNumber(hoard(1, 100), null, OWNER), 100);
  // Shared and not safe, but the largest.
  assert.equal(chooseNumber(claims([100, THIEF], [110, THIEF]), null, OWNER), 100);
  // A number that nobody used comes first when it is as safe.
  assert.equal(chooseNumber(claims([1, THIEF]), null, OWNER), 2);
});

test("only runs out of numbers that the same address used", () => {
  assert.equal(chooseNumber(hoard(8, 100), standingAt(7), THIEF), null);
  assert.equal(chooseNumber(hoard(8, 99), standingAt(7), THIEF), 107);
  assert.equal(chooseNumber(hoard(1, 100), null, THIEF), 0);
  assert.equal(chooseNumber(hoard(0, 101), null, THIEF), null);
});
