import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PAYMENTS } from "../../cli/src/core/escrow.ts";
import { parseAmount, selectPackages, splitAmount, type Availability } from "./payment.ts";

const XLM = { symbol: "XLM", contractId: "", decimals: 7 };

test("reads amounts exactly", () => {
  assert.equal(parseAmount("10", XLM), 100_000_000n);
  assert.equal(parseAmount(" 2.5 ", XLM), 25_000_000n);
  assert.equal(parseAmount(".0000001", XLM), 1n);
  assert.equal(parseAmount("900719925.4740993", XLM), 9_007_199_254_740_993n);
  assert.equal(parseAmount("922337203685.4775807", XLM), 2n ** 63n - 1n);
});

test("refuses amounts that would be misread", () => {
  for (const text of ["", ".", "1,5", "1e3", "-1", "0x10", "1 000", "ten", "1.2.3"]) {
    assert.throws(() => parseAmount(text, XLM), /Enter an amount in XLM/, text);
  }
  assert.throws(() => parseAmount("0.0", XLM), /above zero/);
  assert.throws(() => parseAmount("0.00000001", XLM), /7 decimals/);
  assert.throws(() => parseAmount("922337203685.4775808", XLM), /than can exist/);
});

test("splits without losing a unit", () => {
  const even = splitAmount(100n, ["a", "b"], XLM);
  assert.deepEqual(even, {
    payments: [
      { package: "a", amount: 50n },
      { package: "b", amount: 50n },
    ],
    roundedUp: 0,
  });
  const uneven = splitAmount(100n, ["a", "b", "c"], XLM);
  assert.deepEqual(uneven.payments.map(({ amount }) => amount), [34n, 33n, 33n]);
  assert.equal(uneven.roundedUp, 1);
  const names = Array.from({ length: 35 }, (_, index) => `p${index}`);
  const { payments } = splitAmount(100_000_000n, names, XLM);
  assert.equal(payments.reduce((sum, { amount }) => sum + amount, 0n), 100_000_000n);
});

test("refuses a split where a package gets nothing", () => {
  assert.throws(() => splitAmount(1n, ["a", "b"], XLM), /too little for 2 packages.*0\.0000002 XLM/);
  assert.throws(() => splitAmount(1n, [], XLM), /no package to pay/);
});

test("says why each package is skipped", () => {
  const answers = new Map<string, Availability>([
    ["react", "public"],
    ["secret", "not-public"],
    ["slow", "unchecked"],
    ["express", "public"],
  ]);
  assert.deepEqual(
    selectPackages(["react", "secret", "slow", "express", "unasked"], answers, new Set(["express"])),
    {
      paid: ["react"],
      skipped: [
        { name: "secret", reason: "not-public" },
        { name: "slow", reason: "unchecked" },
        { name: "express", reason: "left-out" },
        { name: "unasked", reason: "not-asked" },
      ],
    },
  );
});

test("keeps to the limit, and fills the place of a package left out", () => {
  const names = Array.from({ length: MAX_PAYMENTS + 2 }, (_, index) => `p${index}`);
  const answers = new Map(names.map((name) => [name, "public" as const]));
  const full = selectPackages(names, answers, new Set());
  assert.equal(full.paid.length, MAX_PAYMENTS);
  assert.deepEqual(full.skipped.map(({ reason }) => reason), ["over-limit", "over-limit"]);
  const { paid } = selectPackages(names, answers, new Set(["p0"]));
  assert.equal(paid.length, MAX_PAYMENTS);
  assert.equal(paid.at(-1), `p${MAX_PAYMENTS}`);
});
