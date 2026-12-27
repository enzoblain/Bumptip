import assert from "node:assert/strict";
import { test } from "node:test";
import { createLocks } from "../test/locks.ts";
import { PendingTransactions, type Locks, type PendingTransaction, type Store } from "./pending.ts";

const payment = (digit: string): PendingTransaction => ({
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
  return { values, store, openTab: (name = "pending") => new PendingTransactions(name, () => store) };
}

test("a reload or a second tab finds the payment, and cannot send another one", () => {
  const { openTab } = browser();
  openTab().add(payment("a"));
  const other = openTab();
  assert.deepEqual(other.get(), payment("a"));
  assert.throws(() => other.add(payment("b")), /not sent/);
  assert.deepEqual(other.get(), payment("a"));
});

test("reads what an earlier version of the site stored, and stores the same", () => {
  const { values, openTab } = browser();
  const stored = `{"hash":"${"a".repeat(64)}","validUntil":1000,"total":"10 XLM","packages":["express","react"]}`;
  values.set("bumptip:pending", stored);
  assert.deepEqual(openTab().get(), payment("a"));
  openTab().settle(payment("a").hash);
  assert.deepEqual([...values], []);
  openTab().add(payment("a"));
  assert.deepEqual([...values], [["bumptip:pending", stored]]);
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
  const blocked = new PendingTransactions("pending", () => {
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

test("keeps a payment whatever the computer's clock says", (t) => {
  const { openTab } = browser();
  const signedAt = Date.now();
  openTab().add({ ...payment("a"), validUntil: Math.floor(signedAt / 1000) + 180 });
  t.mock.timers.enable({ apis: ["Date"], now: signedAt - 86_400_000 });
  assert.ok(openTab().get());
  assert.throws(() => openTab().add(payment("b")), /not sent/);
});

test("lets one tab pay at a time", async () => {
  const locks = createLocks();
  const { store } = browser();
  const [first, second] = [0, 1].map(() => new PendingTransactions("pending", () => store, locks));
  let finish = () => {};
  const paying = first!.exclusively(() => new Promise<void>((resolve) => (finish = resolve)));
  let ran = false;
  const pay = async () => void (ran = true);
  await assert.rejects(second!.exclusively(pay), /already waiting for a signature in this browser/);
  assert.equal(ran, false);
  finish();
  await paying;
  await second!.exclusively(pay);
  assert.equal(ran, true);
});

test("pays without locks when the browser has none or refuses them", async () => {
  const refused = { request: () => Promise.reject(new Error("SecurityError")) } as unknown as Locks;
  for (const locks of [undefined, refused]) {
    let runs = 0;
    const payments = new PendingTransactions("pending", () => browser().store, locks);
    await payments.exclusively(async () => void runs++);
    assert.equal(runs, 1);
  }
});

test("runs a payment that fails once only", async () => {
  let runs = 0;
  const payments = new PendingTransactions("pending", () => browser().store, createLocks());
  const fail = async () => {
    runs++;
    throw new Error("failed");
  };
  await assert.rejects(payments.exclusively(fail), /failed/);
  assert.equal(runs, 1);
});
