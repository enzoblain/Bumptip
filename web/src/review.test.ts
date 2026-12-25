import assert from "node:assert/strict";
import { test } from "node:test";
import type { StandingClaim } from "../../cli/src/core/contract-values.ts";
import { UserError } from "../../cli/src/core/user-error.ts";
import { findChangedClaims, InsufficientBalance, LatestRequest, prepareReview } from "./review.ts";
import type { Wallet } from "./wallet.ts";

const XLM = { symbol: "XLM", contractId: "C-XLM", decimals: 7 };
const USDC = { symbol: "USDC", contractId: "C-USDC", decimals: 7 };
const wallet = (address: string): Wallet => ({ kind: "throwaway", address, sign: async (xdr) => xdr });
const claim: StandingClaim = { sequence: 1, payout: "G", releaseAt: 100 };

/** A contract where each account and token has its own balance and fee. */
function contract(changes: object = {}) {
  const calls: unknown[][] = [];
  return {
    calls,
    async tokenBalance(owner: string, token: string) {
      calls.push(["balance", owner, token]);
      return token === XLM.contractId ? 1000n : 7n;
    },
    ledgerTime: async () => 50,
    getClaim: async (name: string) => (name === "claimed" ? claim : null),
    async fundFee(payer: string, token: string, payments: object[]) {
      calls.push(["fee", payer, token, payments.length]);
      return 3n;
    },
    ...changes,
  };
}

test("a review describes one payment, whatever changes while it loads", async () => {
  const escrow = contract();
  const order = { wallet: wallet("A"), token: XLM, amount: 11n, packages: ["claimed", "free"] };
  const loading = prepareReview(escrow, order);
  Object.assign(order, { wallet: wallet("B"), token: USDC, amount: 5n });
  order.packages.push("late");
  const review = await loading;

  assert.equal(review.wallet.address, "A");
  assert.equal(review.token, XLM);
  assert.equal(review.balance, 1000n);
  assert.equal(review.amount, 11n);
  assert.deepEqual(review.split.payments, [
    { package: "claimed", amount: 6n },
    { package: "free", amount: 5n },
  ]);
  assert.deepEqual(review.claims, [{ name: "claimed", claim }]);
  assert.deepEqual(escrow.calls, [
    ["balance", "A", XLM.contractId],
    ["fee", "A", XLM.contractId, 2],
  ]);
  assert.ok(Object.isFrozen(review));
});

test("stops when the account cannot pay, or a claim cannot be read", async () => {
  const order = { wallet: wallet("A"), token: XLM, amount: 1001n, packages: ["free"] };
  await assert.rejects(prepareReview(contract(), order), InsufficientBalance);
  const unread = contract({ getClaim: async () => Promise.reject(new UserError("unread")) });
  await assert.rejects(prepareReview(unread, { ...order, amount: 1n }), /unread/);
  const cause = "HostError: Error(Contract, #13)";
  const untrusted = contract({
    tokenBalance: async () => Promise.reject(new UserError("refused", { cause })),
  });
  await assert.rejects(prepareReview(untrusted, { ...order, token: USDC }), /only has XLM/);
});

test("an older or cancelled request never answers", () => {
  const requests = new LatestRequest();
  const first = requests.start();
  assert.equal(first(), true);
  const second = requests.start();
  assert.deepEqual([first(), second()], [false, true]);
  requests.cancel();
  assert.equal(second(), false);
  assert.equal(requests.start()(), true);
  assert.deepEqual([first(), second()], [false, false]);
});

test("sees what changed in the claims since the review", () => {
  const before = { now: 50, claims: [{ name: "a", claim }] };
  const changed = (after: Partial<typeof before>) => findChangedClaims(before, { ...before, ...after });
  assert.deepEqual(changed({ now: 99 }), []);
  assert.deepEqual(changed({ now: 100 }), ["a"], "its delay ended");
  assert.deepEqual(changed({ claims: [] }), ["a"]);
  assert.deepEqual(changed({ claims: [...before.claims, { name: "b", claim }] }), ["b"]);
  assert.deepEqual(changed({ claims: [{ name: "a", claim: { ...claim, payout: "H" } }] }), ["a"]);
});
