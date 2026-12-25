import assert from "node:assert/strict";
import { test } from "node:test";
import { mapLimited } from "./concurrency.ts";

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
