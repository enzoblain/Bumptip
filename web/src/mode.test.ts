/**
 * A mode wired to the other one's contract would show fake claims as real, or
 * send a real payment where anyone can claim it. Page tests replace both modes:
 * only these see what is behind them.
 */
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { nativeToScVal } from "@stellar/stellar-sdk/base";
import claims from "../../contracts/claims.json" with { type: "json" };
import deployments from "../../contracts/deployments.json" with { type: "json" };
import npm from "../../contracts/npm-signature.json" with { type: "json" };
import { NETWORK, XLM } from "../../cli/src/core/deployments.ts";
import { readCall, simulated } from "../../cli/test/stellar-server.ts";
import { REAL, TEST } from "./mode.ts";

/** Answers in place of Stellar and npm, and lists the contracts called and the npm addresses read. */
function listen(t: TestContext) {
  const contracts: string[] = [];
  const read: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
    if (new URL(url).origin !== new URL(NETWORK.rpcUrl).origin) {
      read.push(String(url));
      return new Response("{}", { status: 404 });
    }
    const { id, method, params } = (await new Response(init!.body).json()) as {
      id: number;
      method: string;
      params: { transaction: string };
    };
    if (method === "getNetwork") return Response.json({ jsonrpc: "2.0", id, result: { passphrase: NETWORK.passphrase } });
    contracts.push(readCall(params.transaction).contract);
    return Response.json({ jsonrpc: "2.0", id, result: simulated(nativeToScVal(1n, { type: "i128" })) });
  });
  return { contracts, read };
}

test("by default, uses the contract that trusts npm's key, and npm's packages", async (t) => {
  const { contracts, read } = listen(t);
  assert.equal(REAL.testData, false);
  assert.equal(REAL.deployment.registryPublicKey, npm.contract.publicKey);
  assert.equal(REAL.deployment.contractId, deployments.contracts.npm.contractId);
  await REAL.escrow.balance("express", XLM.contractId);
  assert.deepEqual(contracts, [deployments.contracts.npm.contractId]);

  assert.equal(await REAL.findPackage("express"), null);
  assert.equal(await REAL.findClaim("express"), null);
  assert.equal(read.length, 2);
  for (const url of read) assert.ok(url.startsWith("https://registry.npmjs.org/express/"), url);
});

test("test data uses the contract that trusts the fake key, and asks npm nothing", async (t) => {
  const { contracts, read } = listen(t);
  assert.equal(TEST.testData, true);
  assert.equal(TEST.deployment.registryPublicKey, claims.registryPublicKey);
  assert.equal(TEST.deployment.contractId, deployments.contracts.test.contractId);
  await TEST.escrow.balance("express", XLM.contractId);
  assert.deepEqual(contracts, [deployments.contracts.test.contractId]);

  assert.deepEqual(await TEST.findPackage("express"), { authorPage: null });
  assert.equal(await TEST.findClaim("express"), null);
  assert.deepEqual(read, []);
});
