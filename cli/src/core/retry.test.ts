import assert from "node:assert/strict";
import { test } from "node:test";
import { retry } from "./retry.ts";
import { ConnectionError, UserError } from "./user-error.ts";

test("asks again after a lost connection, not after a refusal", async () => {
  let calls = 0;
  const flaky = async () => {
    if (++calls < 3) throw new ConnectionError("busy");
    return calls;
  };
  assert.equal(await retry(flaky, [0, 0]), 3);
  calls = 0;
  await assert.rejects(retry(flaky, [0]), /busy/);

  let refusals = 0;
  const refuse = async () => {
    refusals++;
    throw new UserError("refused");
  };
  await assert.rejects(retry(refuse, [0, 0]), /refused/);
  assert.equal(refusals, 1);
});

test("by default, waits longer each time, 6 seconds in all", async (t) => {
  const waits: number[] = [];
  t.mock.method(globalThis, "setTimeout", (resume: () => void, delay: number) => {
    waits.push(delay);
    queueMicrotask(resume);
  });
  await assert.rejects(retry(async () => Promise.reject(new ConnectionError("busy"))), /busy/);
  assert.deepEqual(waits, [500, 1500, 4000]);
});
