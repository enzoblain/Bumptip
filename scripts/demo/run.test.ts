/** `npm run demo` as a whole: it must only end well when everything it announces happened. */
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { nativeToScVal, TransactionBuilder, xdr } from "@stellar/stellar-sdk/base";
import { fromHex, toHex } from "../../cli/src/core/bytes.ts";
import { parseClaimVersion } from "../../cli/src/core/claim-version.ts";
import { NETWORK, NPM_DEPLOYMENT, SIGNATURE_CHECK, TEST_DEPLOYMENT, transactionUrl, XLM } from "../../cli/src/core/deployments.ts";
import {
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

const PAID = 50_000_000n;
const i128 = (amount: bigint) => nativeToScVal(amount, { type: "i128" });
const u64 = (value: number) => nativeToScVal(value, { type: "u64" });

/** What can go otherwise than the demo announces. */
interface Flaws {
  /** The escrow trusts another key than npm's. */
  otherKey?: boolean;
  /** The escrow accepts a claim whose address or package was changed. */
  acceptsAltered?: boolean;
  /** Refused claims fail for lack of resources, not because the contract stops them. */
  lacksResources?: boolean;
  /** The network records another reason than the one the simulation gave. */
  otherReason?: boolean;
  /** npm serves another file than the one it signed. */
  alteredTarball?: boolean;
  /** The release also takes the money of the other package. */
  drainsOther?: boolean;
  /** The release sends less than what was paid. */
  sendsLess?: boolean;
}

/** A log that says the contract stopped with this error of its own. */
function logOf(code: number): string {
  const error = xdr.ScVal.scvError(xdr.ScError.sceContract(code));
  const body = xdr.ContractEventBody.v0(
    new xdr.ContractEventV0({ topics: [nativeToScVal("error", { type: "symbol" }), error], data: xdr.ScVal.scvVoid() }),
  );
  const type = xdr.ContractEventType.diagnostic;
  const event = new xdr.ContractEvent({ ext: xdr.ExtensionPoint.v0(), contractId: null, type, body });
  return new xdr.DiagnosticEvent({ inSuccessfulContractCall: false, event }).toXDR("base64");
}

/** The result of a transaction that failed, stopped by the contract or not. */
function failed(transaction: string, trapped: boolean, log: string[]) {
  const { InvokeHostFunctionResult: Reason, OperationResult, OperationResultTr, TransactionResultResult } = xdr;
  const reason = trapped
    ? Reason.invokeHostFunctionTrapped()
    : Reason.invokeHostFunctionResourceLimitExceeded();
  const operation = OperationResult.opInner(OperationResultTr.invokeHostFunction(reason));
  const result = new xdr.TransactionResult({
    feeCharged: 100n,
    result: TransactionResultResult.txFailed([operation]),
    ext: xdr.TransactionResultExt.v0(),
  });
  return { ...ended(transaction, null), resultXdr: result.toXDR("base64"), diagnosticEventsXdr: log };
}

/** Runs the demo on a stand-in for testnet and its contracts, which has these flaws. */
async function run(t: TestContext, flaws: Flaws = {}) {
  /** The packages that hold money. */
  const waiting = new Map<string, bigint>();
  /** The first claim that is tried is the genuine one: its package and its version. */
  let genuine: string | undefined;
  let standing: { package: string; claim: xdr.ScVal } | undefined;
  let received = 0n;
  /** The contract that each method was called on. */
  const called = new Map<string, Set<string>>();

  /** What a call returns, or the error that stops it. */
  const call = (envelope: string, isSent: boolean): xdr.ScVal | string => {
    const { contract, method, args } = readCall(envelope);
    const name = String(args[0]);
    if (contract !== XLM.contractId) called.set(method, (called.get(method) ?? new Set()).add(contract));
    if (method === "npm_key") {
      const key = fromHex(TEST_DEPLOYMENT.registryPublicKey);
      return nativeToScVal(flaws.otherKey ? key.map((byte) => byte ^ 1) : key);
    }
    if (method === "balance") return i128(contract === XLM.contractId ? received : (waiting.get(name) ?? 0n));
    if (method === "get_claim") return standing?.package === name ? standing.claim : xdr.ScVal.scvVoid();
    if (method === "fund" && isSent) {
      for (const payment of args[2] as { package: string; amount: bigint }[]) waiting.set(payment.package, payment.amount);
    }
    if (method === "claim") {
      const tried = `${name}@${String(args[1])}`;
      genuine ??= tried;
      if (tried !== genuine && !flaws.acceptsAltered) return "HostError: Error(Crypto, InvalidInput)";
      if (standing) return "HostError: Error(Contract, #8808)";
      const { sequence, address } = parseClaimVersion(String(args[1]))!;
      const claim = contractMap({
        payout: nativeToScVal(address, { type: "address" }),
        release_at: u64(NOW),
        sequence: u64(sequence),
      });
      if (isSent) standing = { package: name, claim };
      return claim;
    }
    if (method === "release" && isSent) {
      received = flaws.sendsLess ? 1n : waiting.get(name)!;
      if (flaws.drainsOther) waiting.clear();
      else waiting.delete(name);
    }
    return method === "release" ? i128(PAID) : xdr.ScVal.scvVoid();
  };

  const results = new Map<string, object>();
  const { sent, url } = await startStellarServer(t, {
    ...READY,
    simulateTransaction: ({ transaction }: { transaction: string }) => {
      const result = call(transaction, false);
      return typeof result === "string" ? { latestLedger: 1, error: result } : simulated(result);
    },
    sendTransaction: ({ transaction }: { transaction: string }) => {
      const hash = toHex(TransactionBuilder.fromXDR(transaction, NETWORK.passphrase).hash());
      const result = call(transaction, true);
      const log = flaws.otherReason ? [logOf(8808)] : [];
      results.set(hash, typeof result === "string" ? failed(transaction, !flaws.lacksResources, log) : ended(transaction, result));
      return { status: "PENDING", hash };
    },
    getTransaction: ({ hash }: { hash: string }) => results.get(hash) ?? NOT_FOUND,
  });
  const ending = await runAgainst(url, "demo/run.ts", [], flaws.alteredTarball ? { ALTERED_TARBALL: "1" } : {});
  return { ...ending, called, methods: sent.map((transaction) => readCall(transaction).method), hashes: [...results.keys()] };
}

/** Checks that the demo stopped, for this reason, and listed what it had sent. */
function assertStopped({ code, output, hashes }: Awaited<ReturnType<typeof run>>, reason: RegExp) {
  assert.equal(code, 1, output);
  assert.match(output, reason);
  assert.doesNotMatch(output, /Everything happened as expected/);
  const [, listed = ""] = output.split("Stopped: ");
  for (const hash of hashes) assert.ok(listed.includes(transactionUrl(hash)), `${hash} is not listed`);
}

test("ends well when each step happens, and links every transaction", async (t) => {
  const { code, output, methods, hashes } = await run(t);
  assert.equal(code, 0, output);
  assert.deepEqual(methods, ["verify_npm_signature", "fund", "claim", "claim", "claim", "claim", "release"]);
  const [, summary = ""] = output.split("Everything happened as expected");
  for (const hash of hashes) assert.ok(summary.includes(transactionUrl(hash)), `${hash} is not linked`);
});

test("only asks the npm escrow for its key: whatever the fake key signs goes to the test contract", async (t) => {
  const { called } = await run(t);
  const test = [TEST_DEPLOYMENT.contractId];
  assert.deepEqual(Object.fromEntries([...called].map(([method, contracts]) => [method, [...contracts]])), {
    npm_key: [NPM_DEPLOYMENT.contractId],
    verify_npm_signature: [SIGNATURE_CHECK.contractId],
    ...{ fund: test, balance: test, get_claim: test, claim: test, release: test },
  });
});

test("stops before it sends anything when the escrow does not trust npm's key", async (t) => {
  const ending = await run(t, { otherKey: true });
  assertStopped(ending, /not observed: the npm escrow contract trusts the key that signed/);
  assert.deepEqual(ending.methods, []);
});

test("stops when the contract would accept an altered claim, and does not send it", async (t) => {
  const ending = await run(t, { acceptsAltered: true });
  assertStopped(ending, /not observed: Refusal 1: address replaced: refused with/);
  assert.deepEqual(ending.methods, ["verify_npm_signature", "fund"]);
});

test("does not take another failure for a refusal of the contract", async (t) => {
  const ending = await run(t, { lacksResources: true });
  assertStopped(ending, /not observed: Refusal 1: address replaced: stopped by the contract/);
  assert.deepEqual(ending.methods, ["verify_npm_signature", "fund", "claim"]);
});

test("stops when the author did not receive everything", async (t) => {
  assertStopped(await run(t, { sendsLess: true }), /not observed: the author received everything/);
});

test("stops before it sends anything when npm serves another file than the one it signed", async (t) => {
  const ending = await run(t, { alteredTarball: true });
  assertStopped(ending, /not observed: npm serves the file it signed/);
  assert.deepEqual(ending.methods, []);
});

test("stops when the network recorded another reason than the expected one", async (t) => {
  const ending = await run(t, { otherReason: true });
  assertStopped(ending, /not observed: Refusal 1: address replaced: recorded with Error\(Crypto, InvalidInput\)/);
  assert.deepEqual(ending.methods, ["verify_npm_signature", "fund", "claim"]);
});

test("stops when the other package lost its money", async (t) => {
  assertStopped(await run(t, { drainsOther: true }), /not observed: the other package kept its money/);
});
