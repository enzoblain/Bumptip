/** The example that the web app shows is test data: it must never be recorded on the contract for real claims. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { nativeToScVal } from "@stellar/stellar-sdk/base";
import deployments from "../../contracts/deployments.json" with { type: "json" };
import { ACCOUNT, contractMap, readCall, simulated, startStellarServer } from "../../cli/test/stellar-server.ts";
import { runAgainst } from "../test/run-script.ts";

test("asks the test contract, and records nothing over a claim that stands", async (t) => {
  const u64 = (value: number) => nativeToScVal(value, { type: "u64" });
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
