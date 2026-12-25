import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { SorobanDataBuilder, xdr } from "@stellar/stellar-sdk/base";
import { NETWORK, TEST_DEPLOYMENT, TOKENS } from "./deployments.ts";
import { Escrow, type SignedTransaction } from "./escrow.ts";
import { ConnectionError, UnconfirmedError, UserError } from "./user-error.ts";

/** An existing account, as testnet described it on 2026-12-25. */
const ACCOUNT = "GCNFCPPYG6AGS2XZTKUXC2LHQN2TV2AXGD6ZIWIK7NG7Z63SZ6Z6PXJ6";
const ACCOUNT_ENTRY = {
  key: "AAAAAAAAAACaUT34N4BpavmaqXFpZ4N1OugXMP2UWQr7Tfz7cs+z5w==",
  xdr: "AAAAAAAAAACaUT34N4BpavmaqXFpZ4N1OugXMP2UWQr7Tfz7cs+z5wAAABdUYqmcAGI2pQAAAAEAAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAADAAAAAABiNwQAAAAAay50/w==",
  lastModifiedLedgerSeq: 1,
};
const HASH = "a".repeat(64);
const DAY = 86_400;
/** The network's time in these tests, far from this computer's. */
const NOW = 1_800_000_000;

/**
 * Starts a Stellar server that gives these answers, and lists the methods it was asked.
 *
 * @param busy - methods to refuse with a 429, once for each time they are listed.
 */
async function serve(
  t: TestContext,
  answers: Record<string, unknown>,
  busy: string[] = [],
  resendDelays: number[] = [],
) {
  const asked: string[] = [];
  const sent: string[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const { id, method, params } = JSON.parse(body) as {
      id: number;
      method: string;
      params?: { transaction: string };
    };
    asked.push(method);
    if (method === "sendTransaction") sent.push(params!.transaction);
    if (busy.includes(method)) {
      busy.splice(busy.indexOf(method), 1);
      response.statusCode = 429;
      response.end("Too Many Requests");
      return;
    }
    const result = method === "getNetwork" ? { passphrase: NETWORK.passphrase } : answers[method];
    if (result === undefined) response.destroy();
    else response.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;
  return { asked, sent, escrow: new Escrow(TEST_DEPLOYMENT.contractId, url, resendDelays) };
}

const READY = {
  getTransaction: {
    status: "NOT_FOUND",
    latestLedger: 2,
    latestLedgerCloseTime: String(NOW),
    oldestLedger: 1,
    oldestLedgerCloseTime: String(NOW - 7 * DAY),
  },
  getLedgerEntries: { entries: [ACCOUNT_ENTRY], latestLedger: 1 },
  simulateTransaction: {
    latestLedger: 1,
    minResourceFee: "100",
    transactionData: new SorobanDataBuilder().build().toXDR("base64"),
    results: [{ auth: [], xdr: xdr.ScVal.scvVoid().toXDR("base64") }],
  },
};
const fund = (escrow: Escrow, beforeSend: (transaction: SignedTransaction) => void) =>
  escrow.fund(
    { address: ACCOUNT, sign: async (transaction) => transaction, beforeSend },
    TOKENS[0]!.contractId,
    [{ package: "express", amount: 1n }],
  );

test("tells which transaction it is before sending it", async (t) => {
  const { asked, escrow } = await serve(t, READY);
  let announced: SignedTransaction | undefined;
  let sentBefore = true;
  await assert.rejects(
    fund(escrow, (transaction) => {
      announced = transaction;
      sentBefore = asked.includes("sendTransaction");
    }),
    (error) =>
      error instanceof UnconfirmedError &&
      error.hash === announced?.hash &&
      error.validUntil === announced.validUntil,
  );
  assert.equal(sentBefore, false);
  assert.ok(asked.includes("sendTransaction"));
});

test("tells a busy server from a missing account", async (t) => {
  const busy = await serve(t, READY, ["getLedgerEntries", "getLedgerEntries"]);
  await assert.rejects(busy.escrow.accountExists(ACCOUNT), ConnectionError);
  await assert.rejects(fund(busy.escrow, () => {}), ConnectionError);
  assert.equal(busy.asked.includes("sendTransaction"), false);
  assert.equal(await busy.escrow.accountExists(ACCOUNT), true);

  const missing = await serve(t, { ...READY, getLedgerEntries: { entries: [], latestLedger: 1 } });
  assert.equal(await missing.escrow.accountExists(ACCOUNT), false);
  await assert.rejects(
    fund(missing.escrow, () => {}),
    (error) => !(error instanceof ConnectionError) && /does not exist on testnet/.test(String(error)),
  );
});

test("dates a transaction with the network's time, not this computer's", async (t) => {
  const { escrow } = await serve(t, READY);
  let validUntil = 0;
  await assert.rejects(fund(escrow, (transaction) => void (validUntil = transaction.validUntil)));
  assert.equal(validUntil, NOW + 180);
});

test("sends nothing when the caller stops it after the signature", async (t) => {
  const { asked, escrow } = await serve(t, READY);
  const refusal = new Error("stop");
  await assert.rejects(
    fund(escrow, () => {
      throw refusal;
    }),
    refusal,
  );
  assert.equal(asked.includes("sendTransaction"), false);
});

test("sends the same transaction again only when the server turned it away", async (t) => {
  const turnedAway = (error: unknown) =>
    error instanceof UserError &&
    !(error instanceof UnconfirmedError) &&
    /did not take transaction [0-9a-f]{64} \(429\)/.test(error.message);
  const once = await serve(t, READY, ["sendTransaction"]);
  await assert.rejects(fund(once.escrow, () => {}), turnedAway);
  assert.equal(once.sent.length, 1);

  // Two refusals, then an answer that is lost: it may have passed, so nothing more is sent.
  const lost = await serve(t, READY, ["sendTransaction", "sendTransaction"], [0, 0, 0, 0]);
  await assert.rejects(fund(lost.escrow, () => {}), UnconfirmedError);
  assert.equal(lost.sent.length, 3);
  assert.equal(new Set(lost.sent).size, 1);

  // Never a ConnectionError, on which callers start over with another transaction.
  for (const [status, attempts] of [["TRY_AGAIN_LATER", 3], ["ERROR", 1]] as const) {
    const answers = { ...READY, sendTransaction: { status, hash: HASH } };
    const { escrow, sent } = await serve(t, answers, [], [0, 0]);
    await assert.rejects(
      fund(escrow, () => {}),
      (error) => error instanceof UserError && !(error instanceof ConnectionError || error instanceof UnconfirmedError),
    );
    assert.equal(sent.length, attempts);
  }
});

test("only calls a missing transaction expired while the server would know it", async (t) => {
  const now = NOW;
  const outcome = async (validUntil: number, keptSince: number) => {
    const { escrow } = await serve(t, {
      getTransaction: {
        status: "NOT_FOUND",
        latestLedger: 2,
        latestLedgerCloseTime: String(now),
        oldestLedger: 1,
        oldestLedgerCloseTime: String(keptSince),
      },
    });
    return escrow.findOutcome(HASH, validUntil);
  };
  assert.equal(await outcome(now + 60, now - 7 * DAY), "unknown");
  assert.equal(await outcome(now - 60, now - 7 * DAY), "expired");
  // No transaction can have such an expiry: waiting for it would last forever.
  assert.equal(await outcome(9e15, now - 7 * DAY), "forgotten");
  assert.equal(await outcome(now - 11 * DAY, now - 7 * DAY), "forgotten");
  assert.equal(await outcome(now - 7 * DAY + 60, now - 7 * DAY), "forgotten");
});
