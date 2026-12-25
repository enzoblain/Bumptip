import assert from "node:assert/strict";
import { test } from "node:test";
import type { History } from "../../cli/src/core/escrow.ts";
import { describeClaim, describeRefund, findUnsubmitted, type ClaimFacts } from "./claim-status.ts";

const DELAY = 100;
const claim = { sequence: 2, payout: "G", releaseAt: 1100 };
const claimed = { type: "claimed", hash: "c", time: 1000, sequence: 2, payout: "G", releaseAt: 1100 } as const;
const released = (hash: string, time: number) =>
  ({ type: "released", hash, time, payout: "G", token: "T", amount: 1n }) as const;
const describe = (facts: Partial<ClaimFacts>) =>
  describeClaim({ claim, waiting: false, now: 1200, claimDelay: DELAY, history: null, ...facts });
const states = (facts: Partial<ClaimFacts>) => {
  const { published, submitted, delay, paid } = describe(facts);
  return [published, submitted, delay, paid].map(({ state }) => state);
};

test("waits for a publication when nobody claimed", () => {
  assert.deepEqual(states({ claim: null, waiting: true }), ["current", "upcoming", "upcoming", "upcoming"]);
});

test("follows the delay to its last second", () => {
  assert.deepEqual(states({ now: 1099, waiting: true }), ["done", "done", "current", "upcoming"]);
  assert.deepEqual(states({ now: 1100, waiting: true }), ["done", "done", "done", "current"]);
  assert.equal(describe({ now: 1100, waiting: true }).paid.outcome, "ready");
});

test("knows when a claim was submitted even without its event", () => {
  assert.deepEqual(describe({}).submitted, { state: "done", time: 1000, hash: undefined });
  const history: History = { since: 0, events: [claimed] };
  assert.equal(describe({ history }).submitted.hash, "c");
});

test("only counts payments made under the standing claim", () => {
  const history: History = { since: 0, events: [released("new", 1150), claimed, released("old", 900)] };
  assert.deepEqual(describe({ history }).paid, { state: "done", outcome: "paid", hashes: ["new"] });
});

test("does not guess what servers forgot", () => {
  assert.equal(describe({ history: { since: 1001, events: [] } }).paid.outcome, "forgotten");
  assert.equal(describe({ history: { since: 1000, events: [claimed] } }).paid.outcome, "nothing");
  assert.equal(describe({ history: null }).paid.outcome, "unread");
});

test("applies the refund rule of the contract", () => {
  const deposit = { amount: 1n, fundedAt: 500 };
  assert.deepEqual(describeRefund(deposit, null, 600, 200), { open: false, from: 700 });
  assert.deepEqual(describeRefund(deposit, null, 700, 200), { open: true, until: null });
  assert.deepEqual(describeRefund(deposit, claim, 1099, 200), { open: true, until: 1100 });
  assert.deepEqual(describeRefund(deposit, claim, 1100, 200), { open: false, from: 1300 });
  assert.deepEqual(describeRefund({ amount: 1n, fundedAt: 1250 }, claim, 1300, 200), { open: false, from: 1450 });
});

test("finds a published claim the contract does not have", () => {
  const published = [
    { version: "3", sequence: 3, address: "G" },
    { version: "2", sequence: 2, address: "G" },
  ];
  assert.equal(findUnsubmitted(published, claim)?.sequence, 3);
  assert.equal(findUnsubmitted(published.slice(1), claim), null);
  assert.equal(findUnsubmitted([{ version: "0", sequence: 0, address: "G" }], null)?.sequence, 0);
  assert.equal(findUnsubmitted([], null), null);
});
