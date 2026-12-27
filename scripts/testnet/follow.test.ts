import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { TRANSACTION_TIMEOUT } from "../../cli/src/core/transactions.ts";
import { ConnectionError, UnconfirmedError } from "../../cli/src/core/user-error.ts";
import { sendOnce, waitForLedger } from "./follow.ts";
import { runScript } from "./script.ts";

const FAST = { delays: [0, 0], interval: 0 };
const receipt = { hash: "new", value: null };
const lost = () => new UnconfirmedError("lost", "sent", Math.floor(Date.now() / 1000) + 60);

/** An escrow that gives these outcomes in turn. */
function escrow(...outcomes: ("passed" | "failed" | "expired" | "unknown")[]) {
  return { findOutcome: async () => outcomes.shift()! };
}

test("starts again when nothing was sent", async () => {
  let calls = 0;
  const send = async () => {
    if (++calls < 3) throw new ConnectionError("busy");
    return receipt;
  };
  assert.equal(await sendOnce(escrow(), send, FAST), "new");
});

test("never sends a second transaction once the first one left", async () => {
  let calls = 0;
  const send = async () => {
    calls++;
    throw lost();
  };
  assert.equal(await sendOnce(escrow("unknown", "unknown", "passed"), send, FAST), "sent");
  assert.equal(calls, 1);
  await assert.rejects(sendOnce(escrow("unknown", "expired"), send, FAST), /did not pass \(expired\)/);
  assert.equal(calls, 2);
});

test("says that a transaction was sent, with its hash, when it cannot be followed", async () => {
  const send = async () => Promise.reject(lost());
  const unknown = /Transaction sent was sent, but its result is unknown/;
  const gone = {
    findOutcome: async () => {
      throw new ConnectionError("no answer");
    },
  };
  await assert.rejects(sendOnce(gone, send, FAST), unknown);
  await assert.rejects(sendOnce({ findOutcome: async () => "forgotten" }, send, FAST), unknown);
  await assert.rejects(sendOnce({ findOutcome: async () => "unknown" }, send, { ...FAST, limit: 0 }), unknown);
});

test("waits with the network's clock, whatever this computer's says", async () => {
  // Both far in the past for this computer.
  const times = [1000, 1000, 1005, 1060];
  await waitForLedger({ ledgerTime: async () => times.shift()! }, 1060, { ...FAST, limit: 1000 });
  assert.equal(times.length, 0);
  await assert.rejects(
    waitForLedger({ ledgerTime: async () => 1000 }, 1060, { ...FAST, interval: 2, limit: 1 }),
    /stopped closing ledgers/,
  );
});

/** Makes every wait end at once, and lists them. The clock moves as if they had taken their time. */
function skipWaits(t: TestContext): number[] {
  const waits: number[] = [];
  let now = 0;
  t.mock.method(performance, "now", () => now);
  t.mock.method(globalThis, "setTimeout", (resume: () => void, delay: number) => {
    waits.push(delay);
    now += delay;
    queueMicrotask(resume);
  });
  return waits;
}
const total = (waits: number[]) => waits.reduce((sum, wait) => sum + wait, 0);

test("by default, asks a busy server again for 31 seconds", async (t) => {
  const waits = skipWaits(t);
  await assert.rejects(sendOnce(escrow(), async () => Promise.reject(new ConnectionError("busy"))), /busy/);
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 16_000]);
});

test("by default, follows a transaction for longer than it stays valid, every 3 seconds", async (t) => {
  const waits = skipWaits(t);
  const unknown = { findOutcome: async () => "unknown" as const };
  await assert.rejects(sendOnce(unknown, async () => Promise.reject(lost())), /its result is unknown/);
  assert.deepEqual([...new Set(waits)], [3000]);
  assert.ok(total(waits) > (TRANSACTION_TIMEOUT + 120) * 1000, `followed for ${total(waits)} ms`);
});

test("by default, calls testnet stuck after 3 minutes without a ledger", async (t) => {
  const waits = skipWaits(t);
  await assert.rejects(waitForLedger({ ledgerTime: async () => 1000 }, 1060), /stopped closing ledgers/);
  assert.deepEqual([...new Set(waits)], [3000]);
  assert.ok(Math.abs(total(waits) - 180_000) <= 3000, `waited ${total(waits)} ms`);
});

test("a failed script lists what it sent, and explains a wrong environment", async (t) => {
  const errors: string[] = [];
  t.mock.method(console, "error", (line: string) => void errors.push(line));
  t.after(() => (process.exitCode = 0));
  const fail = async (_: string, sent: string[]) => {
    sent.push("abc");
    throw new ConnectionError("no answer");
  };
  await runScript(fail, {});
  assert.equal(process.exitCode, 1);
  assert.match(errors.join("\n"), /Stopped: no answer\nSent before that[^]*\/tx\/abc/);
  errors.length = 0;
  await runScript(fail, { STELLAR_RPC_URL: "not an address" });
  assert.match(errors.join("\n"), /^\nStopped: STELLAR_RPC_URL is not a web address/);
});
