import assert from "node:assert/strict";
import { test } from "node:test";
import { PendingPayments, type PendingPayment, type Store } from "./pending.ts";

const payment = (digit: string): PendingPayment => ({
  hash: digit.repeat(64),
  validUntil: 1000,
  total: "10 XLM",
  packages: ["express", "react"],
});

/** What the tabs of one browser share. */
function browser() {
  const values = new Map<string, string>();
  const store: Store = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
  return { values, openTab: (name = "pending") => new PendingPayments(name, () => store) };
}

test("a reload or a second tab finds the payment, and cannot send another one", () => {
  const { openTab } = browser();
  openTab().add(payment("a"));
  const other = openTab();
  assert.deepEqual(other.get(), payment("a"));
  assert.throws(() => other.add(payment("b")), /not sent/);
  assert.deepEqual(other.get(), payment("a"));
});

test("keeps the payment until its own result was shown", () => {
  const { openTab } = browser();
  const tab = openTab();
  tab.add(payment("a"));
  openTab().settle("b".repeat(64));
  assert.deepEqual(tab.get(), payment("a"));
  openTab().settle(payment("a").hash);
  assert.equal(tab.get(), null);
  tab.add(payment("b"));
});

test("keeps test data apart", () => {
  const { openTab } = browser();
  openTab("test-pending").add(payment("a"));
  assert.equal(openTab().get(), null);
});

test("still blocks a second payment in the tab when storage is blocked", () => {
  const blocked = new PendingPayments("pending", () => {
    throw new Error("SecurityError");
  });
  blocked.add(payment("a"));
  assert.deepEqual(blocked.get(), payment("a"));
  assert.throws(() => blocked.add(payment("b")), /not sent/);
  blocked.settle(payment("a").hash);
  assert.equal(blocked.get(), null);
});

test("ignores stored values that are not a payment", () => {
  const { values, openTab } = browser();
  for (const value of ["{", "3", "[]", "{}", JSON.stringify({ ...payment("a"), hash: "x" }), JSON.stringify({ ...payment("a"), packages: [] })]) {
    values.set("bumptip:pending", value);
    assert.equal(openTab().get(), null, value);
  }
});
