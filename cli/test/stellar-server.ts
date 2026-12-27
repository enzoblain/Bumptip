/** Stands in for a Stellar server, at the edge of the code that calls testnet. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import { Address, nativeToScVal, scValToNative, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk/base";
import { NETWORK } from "../src/core/deployments.ts";

/** An existing account, as testnet described it on 2026-12-25. */
export const ACCOUNT = "GCNFCPPYG6AGS2XZTKUXC2LHQN2TV2AXGD6ZIWIK7NG7Z63SZ6Z6PXJ6";
export const ACCOUNT_ENTRY = {
  key: "AAAAAAAAAACaUT34N4BpavmaqXFpZ4N1OugXMP2UWQr7Tfz7cs+z5w==",
  xdr: "AAAAAAAAAACaUT34N4BpavmaqXFpZ4N1OugXMP2UWQr7Tfz7cs+z5wAAABdUYqmcAGI2pQAAAAEAAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAADAAAAAABiNwQAAAAAay50/w==",
  lastModifiedLedgerSeq: 1,
};
/** In seconds. */
export const DAY = 86_400;
/** The network's time in these tests, far from this computer's. */
export const NOW = 1_800_000_000;

/** Given as a result, refuses the request with a 429: the server did not look at it. */
export const TURNED_AWAY = Symbol("429");
/** Given as a result, answers with a 504: a server behind may have taken the request. */
export const TIMED_OUT = Symbol("504");

/** Results by method: a value, or a function of the request. Undefined drops the connection. */
export type Answers = Record<string, unknown>;

/**
 * Starts a server that gives these answers, and lists the methods it was asked
 * and the transactions it was sent.
 *
 * @param busy - methods to turn away first, once for each time they are listed.
 */
export async function startStellarServer(t: TestContext, answers: Answers, busy: string[] = []) {
  const asked: string[] = [];
  const sent: string[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const { id, method, params = {} } = JSON.parse(body) as {
      id: number;
      method: string;
      params?: { transaction?: string };
    };
    asked.push(method);
    if (method === "sendTransaction") sent.push(params.transaction!);
    const testnet: Answers = { getNetwork: { passphrase: NETWORK.passphrase } };
    let given = { ...testnet, ...answers }[method];
    if (busy.includes(method)) {
      busy.splice(busy.indexOf(method), 1);
      given = TURNED_AWAY;
    }
    const result: unknown = typeof given === "function" ? given(params) : given;
    if (result === undefined) response.destroy();
    else if (typeof result === "symbol") response.writeHead(Number(result.description)).end("Not JSON");
    else response.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  return { asked, sent, url: `http://127.0.0.1:${port}` };
}

/** Says that a transaction is unknown, at the network's time. */
export const NOT_FOUND = {
  status: "NOT_FOUND",
  latestLedger: 2,
  latestLedgerCloseTime: String(NOW),
  oldestLedger: 1,
  oldestLedgerCloseTime: String(NOW - 7 * DAY),
};

/** The simulation of a call that returns this value. */
export function simulated(value: xdr.ScVal) {
  return {
    latestLedger: 1,
    minResourceFee: "100",
    transactionData: new SorobanDataBuilder().setResourceFee(100).build().toXDR("base64"),
    results: [{ auth: [], xdr: value.toXDR("base64") }],
  };
}

/** Reads the call that a transaction makes. */
export function readCall(envelope: string) {
  const [operation] = TransactionBuilder.fromXDR(envelope, NETWORK.passphrase).operations;
  assert.ok(operation?.type === "invokeHostFunction");
  assert.ok(operation.func.type === "hostFunctionTypeInvokeContract");
  const { contractAddress, functionName, args } = operation.func.invokeContract;
  return {
    contract: Address.fromScAddress(contractAddress).toString(),
    method: functionName.toString(),
    args: args.map((argument) => scValToNative(argument) as unknown),
  };
}

/** Everything needed to prepare a transaction. The connection drops when it is sent. */
export const READY: Answers = {
  getTransaction: NOT_FOUND,
  getLedgerEntries: { entries: [ACCOUNT_ENTRY], latestLedger: 1 },
  simulateTransaction: simulated(xdr.ScVal.scvVoid()),
};

/** The result of a transaction that ended: the value it returned, or null when it failed. */
export function ended(transaction: string, returned: xdr.ScVal | null) {
  const { TransactionResultResult: Result } = xdr;
  return {
    ...NOT_FOUND,
    status: returned ? "SUCCESS" : "FAILED",
    ledger: 2,
    createdAt: String(NOW),
    applicationOrder: 1,
    feeBump: false,
    envelopeXdr: transaction,
    resultXdr: new xdr.TransactionResult({
      feeCharged: 100n,
      result: returned ? Result.txSuccess([]) : Result.txFailed([]),
      ext: xdr.TransactionResultExt.v0(),
    }).toXDR("base64"),
    resultMetaXdr: xdr.TransactionMeta.v4(
      new xdr.TransactionMetaV4({
        ext: xdr.ExtensionPoint.v0(),
        txChangesBefore: [],
        operations: [],
        txChangesAfter: [],
        sorobanMeta: new xdr.SorobanTransactionMetaV2({
          ext: xdr.SorobanTransactionMetaExt.v0(),
          returnValue: returned,
        }),
        events: [],
        diagnosticEvents: [],
      }),
    ).toXDR("base64"),
  };
}

/** An event of a contract, as servers list it. */
export function listedEvent(hash: string, contractId: string, topics: xdr.ScVal[], data: xdr.ScVal) {
  return {
    type: "contract",
    ledger: 1,
    ledgerClosedAt: new Date(NOW * 1000).toISOString(),
    contractId,
    id: hash,
    txHash: hash,
    topic: topics.map((topic) => topic.toXDR("base64")),
    value: data.toXDR("base64"),
  };
}

/** What the server keeps: ledgers 1 to 100. */
export const HEALTH = { status: "healthy", latestLedger: 100, oldestLedger: 1, ledgerRetentionWindow: 100 };

/** One page of events. `ledger` is the last one it covers, out of 100. */
export function eventPage(ledger: number, events: object[]) {
  return {
    ...{ latestLedger: 100, latestLedgerCloseTime: String(NOW) },
    ...{ oldestLedger: 1, oldestLedgerCloseTime: String(NOW - 7 * DAY) },
    cursor: `${(BigInt(ledger) << 32n) + 5n}-0000000001`,
    events,
  };
}

/** Writes a map of the contract, whose keys are symbols. */
export function contractMap(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  return xdr.ScVal.scvMap(
    Object.entries(fields).map(
      ([key, val]) => new xdr.ScMapEntry({ key: nativeToScVal(key, { type: "symbol" }), val }),
    ),
  );
}
