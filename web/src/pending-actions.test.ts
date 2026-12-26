import "../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { XLM } from "../../cli/src/core/deployments.ts";
import { ALICE, BOB, SIGNED } from "../test/stubs.tsx";
import { listPendingRefunds } from "./pending-actions.ts";

const START = `bumptip:pending:refund:express:${XLM.contractId}`;
const PENDING = JSON.stringify({ ...SIGNED, total: "5 XLM", packages: ["express"] });

afterEach(() => localStorage.clear());

test("after a real reload, the refunds are found in what the browser stored", () => {
  // Nothing in this file asked for them before: the page only knows what is stored.
  localStorage.setItem(`${START}:${ALICE}`, PENDING);
  assert.deepEqual(listPendingRefunds({ testData: false }, "express"), [{ token: XLM, account: ALICE }]);
  assert.deepEqual(listPendingRefunds({ testData: true }, "express"), []);
  assert.deepEqual(listPendingRefunds({ testData: false }, "react"), []);
});

test("what cannot be a refund is not listed", () => {
  localStorage.setItem(START, PENDING);
  localStorage.setItem(`${START}:not-an-account`, PENDING);
  localStorage.setItem(`${START}:${BOB}`, "{");
  assert.deepEqual(listPendingRefunds({ testData: false }, "express"), []);
});
