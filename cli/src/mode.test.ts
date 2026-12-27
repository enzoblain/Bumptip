/** `--test-data` and the default path never share a registry, a key or a contract. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { promisify } from "node:util";
import { Keypair, xdr } from "@stellar/stellar-sdk/base";
import claims from "../../contracts/claims.json" with { type: "json" };
import deployments from "../../contracts/deployments.json" with { type: "json" };
import npm from "../../contracts/npm-signature.json" with { type: "json" };
import { readCall, simulated, startStellarServer } from "../test/stellar-server.ts";
import { emptyRegistry } from "../test-registry/registry.ts";
import { REAL, TEST } from "./mode.ts";

const { npm: npmContract, test: testContract } = deployments.contracts;

test("each mode pairs a registry with the contract that trusts its key", () => {
  assert.equal(REAL.registry.url, "https://registry.npmjs.org");
  assert.equal(REAL.deployment.contractId, npmContract.contractId);
  assert.equal(REAL.deployment.registryPublicKey, npm.contract.publicKey);
  assert.equal(REAL.warning, null);

  assert.ok(Object.keys(emptyRegistry()).every((url) => url.startsWith(TEST.registry.url)));
  assert.equal(TEST.deployment.contractId, testContract.contractId);
  assert.equal(TEST.deployment.registryPublicKey, claims.registryPublicKey);
  assert.match(TEST.warning!, new RegExp(`TEST DATA.*${testContract.contractId}`));
});

/** Runs `bumptip release`, and returns what it printed and the contracts it called. */
async function release(t: TestContext, ...options: string[]) {
  const called: string[] = [];
  const { url } = await startStellarServer(t, {
    simulateTransaction: ({ transaction }: { transaction: string }) => {
      called.push(readCall(transaction).contract);
      return simulated(xdr.ScVal.scvVoid());
    },
  });
  const env = { PATH: process.env["PATH"], STELLAR_RPC_URL: url, STELLAR_SECRET_KEY: Keypair.random().secret() };
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [join(import.meta.dirname, "main.ts"), "release", "express", ...options],
    { env },
  ).catch((error: { stdout: string }) => error);
  return { stdout, called: [...new Set(called)] };
}

test("the command only calls the test contract with --test-data, and says so", async (t) => {
  const real = await release(t);
  assert.deepEqual(real.called, [npmContract.contractId]);
  assert.doesNotMatch(real.stdout, /TEST DATA/);
  const fake = await release(t, "--test-data");
  assert.deepEqual(fake.called, [testContract.contractId]);
  assert.match(fake.stdout, /TEST DATA/);
});
