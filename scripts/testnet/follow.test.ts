import assert from "node:assert/strict";
import { test } from "node:test";
import { ConnectionError, UnconfirmedError } from "../../cli/src/core/user-error.ts";
import { createAccount } from "./accounts.ts";
import { sendOnce } from "./follow.ts";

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

test("asks friendbot a few times, and accepts an account whose answer was lost", async () => {
  let asked = 0;
  const refuse = async () => {
    asked++;
    return new Response(null, { status: 429 });
  };
  await assert.rejects(createAccount({ accountExists: async () => false }, refuse, [0, 0]), /Friendbot/);
  assert.equal(asked, 3);
  const signer = await createAccount({ accountExists: async () => true }, refuse, [0, 0]);
  assert.match(signer.address, /^G/);
  assert.equal(asked, 4);
});
