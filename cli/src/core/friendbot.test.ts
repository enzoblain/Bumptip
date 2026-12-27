import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { friendbotUrl } from "./deployments.ts";
import { createAccount } from "./friendbot.ts";
import { ConnectionError } from "./user-error.ts";

const FAST = { delays: [0, 0], timeout: 5 };

/** Stands for friendbot, and lists the addresses it was asked. */
function stubFriendbot(t: TestContext, answer: (signal: AbortSignal) => Promise<Response>) {
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", (url: string, init?: RequestInit) => {
    asked.push(url);
    // Without a limit, a friendbot that hangs would never be given up.
    return answer(init?.signal ?? assert.fail("no time limit"));
  });
  return asked;
}

const refused = async () => new Response(null, { status: 429 });

/** Answers far too late: only the time limit ends the request before. */
const hanging = (signal: AbortSignal) =>
  new Promise<Response>((resolve, reject) => {
    const late = setTimeout(() => resolve(new Response("{}")), 1000);
    signal.addEventListener("abort", () => {
      clearTimeout(late);
      reject(signal.reason as Error);
    });
  });

test("creates an account once friendbot funded it and the network shows it", async (t) => {
  const asked = stubFriendbot(t, async () => new Response("{}"));
  const checked: string[] = [];
  // The Stellar server is one ledger late.
  const signer = await createAccount(async (address) => checked.push(address) > 1, FAST);
  assert.deepEqual(asked, [friendbotUrl(signer.address)]);
  assert.deepEqual(checked, [signer.address, signer.address]);
});

test("accepts an account that friendbot funded without its answer arriving", async (t) => {
  for (const answer of [refused, hanging, () => Promise.reject(new TypeError("offline"))]) {
    const asked = stubFriendbot(t, answer);
    await createAccount(async () => true, FAST);
    assert.equal(asked.length, 1);
  }
});

test("gives up on a friendbot that refuses or hangs, after a few attempts for one account", async (t) => {
  for (const answer of [refused, hanging]) {
    const asked = stubFriendbot(t, answer);
    await assert.rejects(
      createAccount(async () => false, FAST),
      (error) => error instanceof ConnectionError && /did not fund the account/.test(error.message),
    );
    assert.equal(asked.length, 3);
    assert.equal(new Set(asked).size, 1);
  }
});

test("says so when the network does not show an account that was funded", async (t) => {
  const asked = stubFriendbot(t, async () => new Response("{}"));
  await assert.rejects(createAccount(async () => false, FAST), /funded an account that the Stellar server does not show/);
  assert.equal(asked.length, 1);
});

test("gives friendbot 30 seconds for each answer", async (t) => {
  stubFriendbot(t, async () => new Response("{}"));
  const limits = t.mock.method(AbortSignal, "timeout").mock;
  await createAccount(async () => true);
  assert.deepEqual(limits.calls.map((call) => call.arguments), [[30_000]]);
});

test("by default, asks friendbot again for 37 seconds", async (t) => {
  const asked = stubFriendbot(t, refused);
  const waits: number[] = [];
  t.mock.method(globalThis, "setTimeout", (resume: () => void, delay: number) => {
    waits.push(delay);
    queueMicrotask(resume);
  });
  await assert.rejects(createAccount(async () => false), /did not fund the account/);
  assert.deepEqual(waits, [2000, 5000, 10_000, 20_000]);
  assert.equal(asked.length, 5);
});
