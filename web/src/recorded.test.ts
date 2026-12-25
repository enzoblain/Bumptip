import assert from "node:assert/strict";
import { test } from "node:test";
import recorded from "../../contracts/recorded-claim.json" with { type: "json" };
import { TEST_DEPLOYMENT, TOKENS } from "../../cli/src/core/deployments.ts";
import type { PackageEvent } from "../../cli/src/core/history.ts";
import { describeClaim } from "./claim-status.ts";
import { COMPLETE_CLAIM, findMissing, findRecording } from "./recorded.ts";

const { contractId } = TEST_DEPLOYMENT;
const { claim } = recorded;

test("tells the whole claim without any event from a server", () => {
  const recording = findRecording(contractId, COMPLETE_CLAIM, claim);
  assert.ok(recording, "the recording belongs to the test contract in use");
  const { submitted, paid } = describeClaim({
    claim,
    waiting: false,
    now: claim.releaseAt + 365 * 86_400,
    claimDelay: TEST_DEPLOYMENT.claimDelay,
    history: { since: 0, events: recording.events },
  });
  const [released] = recording.events;
  assert.ok(released?.type === "released" && released.token === TOKENS[0]!.contractId);
  const hashOf = (type: string) => recorded.events.find((event) => event.type === type)!.hash;
  assert.equal(submitted.hash, hashOf("claimed"));
  assert.deepEqual(paid, { state: "done", outcome: "paid", hashes: [hashOf("released")] });
});

test("the recorded claim cannot be replaced", () => {
  assert.equal(claim.sequence, Number.MAX_SAFE_INTEGER);
});

test("shows no recording for anything else than the recorded claim", () => {
  assert.equal(findRecording("another contract", COMPLETE_CLAIM, claim), null);
  assert.equal(findRecording(contractId, "express", claim), null);
  assert.equal(findRecording(contractId, COMPLETE_CLAIM, null), null);
  assert.equal(findRecording(contractId, COMPLETE_CLAIM, { ...claim, payout: "G" }), null);
});

test("only adds the events that are not listed", () => {
  const recording = findRecording(contractId, COMPLETE_CLAIM, claim)!;
  const [released, ...older] = recording.events as [PackageEvent, ...PackageEvent[]];
  assert.deepEqual(findMissing(recording, []), recording.events);
  assert.deepEqual(findMissing(recording, [released]), older);
  assert.deepEqual(findMissing(recording, recording.events), []);
  assert.deepEqual(findMissing(null, []), []);
});
