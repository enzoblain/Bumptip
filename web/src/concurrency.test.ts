import assert from "node:assert/strict";
import { test } from "node:test";
import { ConnectionError, UserError } from "../../cli/src/core/user-error.ts";
import { mapLimited, retry } from "./concurrency.ts";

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

test("keeps the order and the limit", async () => {
  let running = 0;
  let most = 0;
  const results = await mapLimited([5, 1, 3, 2], 2, async (item) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, item));
    running--;
    return item * 2;
  });
  assert.deepEqual(results, [10, 2, 6, 4]);
  assert.equal(most, 2);
});
