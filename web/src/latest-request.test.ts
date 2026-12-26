import assert from "node:assert/strict";
import { test } from "node:test";
import { LatestRequest } from "./latest-request.ts";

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
