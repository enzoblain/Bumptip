import assert from "node:assert/strict";
import { test } from "node:test";
import recorded from "../../contracts/recorded-claim.json" with { type: "json" };
import { TEST_DEPLOYMENT, TOKENS } from "../../cli/src/core/deployments.ts";
import type { PackageEvent } from "../../cli/src/core/history.ts";
import { describeClaim } from "./claim-status.ts";
import { COMPLETE_CLAIM, findMissing, findRecording } from "./recorded.ts";

const { contractId } = TEST_DEPLOYMENT;

test("tells the whole claim without any event from a server", () => {
  const recording = findRecording(contractId, COMPLETE_CLAIM);
  assert.ok(recording, "the recording belongs to the test contract in use");
  const { submitted, paid } = describeClaim({
    claim: recording.claim,
    waiting: false,
    now: recording.recordedAt,
    claimDelay: TEST_DEPLOYMENT.claimDelay,
    history: { since: 0, events: recording.events },
  });
  const [released] = recording.events;
  assert.ok(released?.type === "released" && released.token === TOKENS[0]!.contractId);
  const hashOf = (type: string) => recorded.events.find((event) => event.type === type)!.hash;
  assert.equal(submitted.hash, hashOf("claimed"));
  assert.deepEqual(paid, { state: "done", outcome: "paid", hashes: [hashOf("released")] });
});

test("the recording belongs to one package of one contract", () => {
  assert.equal(findRecording("another contract", COMPLETE_CLAIM), null);
  assert.equal(findRecording(contractId, "express"), null);
});

test("only adds the events that are not listed", () => {
  const recording = findRecording(contractId, COMPLETE_CLAIM)!;
  const [released, ...older] = recording.events as [PackageEvent, ...PackageEvent[]];
  assert.deepEqual(findMissing(recording, []), recording.events);
  assert.deepEqual(findMissing(recording, [released]), older);
  assert.deepEqual(findMissing(recording, recording.events), []);
  assert.deepEqual(findMissing(null, []), []);
});
