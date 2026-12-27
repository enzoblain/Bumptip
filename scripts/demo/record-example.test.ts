/** The example that the web app shows is test data: it must never be recorded on the contract for real claims. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { nativeToScVal, TransactionBuilder, xdr } from "@stellar/stellar-sdk/base";
import { toHex } from "../../cli/src/core/bytes.ts";
import { NETWORK } from "../../cli/src/core/deployments.ts";
import deployments from "../../contracts/deployments.json" with { type: "json" };
import {
  ACCOUNT,
  contractMap,
  ended,
  NOT_FOUND,
  NOW,
  readCall,
  READY,
  simulated,
  startStellarServer,
} from "../../cli/test/stellar-server.ts";
import { runAgainst } from "../test/run-script.ts";

const u64 = (value: number) => nativeToScVal(value, { type: "u64" });

test("asks the test contract, and records nothing over a claim that stands", async (t) => {
  const claim = contractMap({ payout: nativeToScVal(ACCOUNT, { type: "address" }), release_at: u64(1), sequence: u64(1) });
  const called: string[] = [];
  const { url, sent } = await startStellarServer(t, {
    simulateTransaction: ({ transaction }: { transaction: string }) => {
      called.push(readCall(transaction).contract);
      return simulated(claim);
    },
  });
  const { code, output } = await runAgainst(url, "demo/record-example.ts");
  assert.equal(code, 1, output);
  assert.match(output, /already claimed on this contract/);
  assert.deepEqual(called, [deployments.contracts.test.contractId]);
  assert.deepEqual(sent, []);
});

test("waits for the end of the delay before it asks for the money", async (t) => {
  const releaseAt = NOW + 60;
  const claim = contractMap({
    payout: nativeToScVal(ACCOUNT, { type: "address" }),
    release_at: u64(releaseAt),
    sequence: u64(1),
  });
  let isClaimed = false;
  /** The network's time, as last told: the delay is over from the second answer after the claim. */
  let told = NOW;
  let answers = 0;
  let releasedAt: number | undefined;
  const results = new Map<string, object>();
  const { url } = await startStellarServer(t, {
    ...READY,
    simulateTransaction: ({ transaction }: { transaction: string }) => {
      const { method } = readCall(transaction);
      if (method === "get_claim") return simulated(isClaimed ? claim : xdr.ScVal.scvVoid());
      if (method !== "release") return simulated(method === "claim" ? claim : xdr.ScVal.scvVoid());
      releasedAt = told;
      // Stops the script here, before it writes its file.
      return { latestLedger: 1, error: "HostError: Error(Contract, #1)" };
    },
    sendTransaction: ({ transaction }: { transaction: string }) => {
      const hash = toHex(TransactionBuilder.fromXDR(transaction, NETWORK.passphrase).hash());
      const { method } = readCall(transaction);
      isClaimed ||= method === "claim";
      results.set(hash, ended(transaction, method === "claim" ? claim : xdr.ScVal.scvVoid()));
      return { status: "PENDING", hash };
    },
    getTransaction: ({ hash }: { hash: string }) => {
      const result = results.get(hash);
      if (result) return result;
      if (isClaimed && ++answers > 1) told = releaseAt;
      return { ...NOT_FOUND, latestLedgerCloseTime: String(told) };
    },
  });
  const { code, output } = await runAgainst(url, "demo/record-example.ts");
  assert.equal(code, 1, output);
  assert.equal(releasedAt, releaseAt, output);
});
