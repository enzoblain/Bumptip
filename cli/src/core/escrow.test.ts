import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Account, Address, nativeToScVal, TransactionBuilder, xdr } from "@stellar/stellar-sdk/base";
import {
  ACCOUNT,
  ACCOUNT_ENTRY,
  contractMap,
  DAY,
  ended,
  eventPage,
  HEALTH,
  listedEvent,
  NOT_FOUND,
  NOW,
  READY,
  simulated,
  startStellarServer,
  TIMED_OUT,
  type Answers,
} from "../../test/stellar-server.ts";
import { NETWORK, TEST_DEPLOYMENT, TOKENS } from "./deployments.ts";
import { Escrow } from "./escrow.ts";
import type { SignedTransaction } from "./signer.ts";
import { ConnectionError, InsufficientBalance, UnconfirmedError, UserError } from "./user-error.ts";

const HASH = "a".repeat(64);
const { contractId } = TEST_DEPLOYMENT;

/** Calls the test contract through a server that gives these answers. */
async function serve(t: TestContext, answers: Answers, busy: string[] = [], resendDelays: number[] = []) {
  const { asked, sent, url } = await startStellarServer(t, answers, busy);
  return { asked, sent, escrow: new Escrow(contractId, url, resendDelays) };
}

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

  // A gateway that gave up says nothing of the server behind it.
  const timedOut = await serve(t, { ...READY, sendTransaction: TIMED_OUT }, [], [0, 0]);
  await assert.rejects(fund(timedOut.escrow, () => {}), UnconfirmedError);
  assert.equal(timedOut.sent.length, 1);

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

test("says why the network refused a transaction, and only that it can be sent again when that helps", async (t) => {
  const { TransactionResultResult: Result } = xdr;
  const refusal = async (result?: xdr.TransactionResultResult) => {
    const errorResultXdr =
      result &&
      new xdr.TransactionResult({ feeCharged: 0n, result, ext: xdr.TransactionResultExt.v0() }).toXDR("base64");
    const { escrow, sent } = await serve(t, {
      ...READY,
      sendTransaction: { status: "ERROR", hash: HASH, errorResultXdr },
    });
    const error: unknown = await fund(escrow, () => {}).catch((reason: unknown) => reason);
    assert.ok(error instanceof UserError && !(error instanceof UnconfirmedError));
    assert.equal(sent.length, 1);
    assert.match(error.message, /^Testnet refused transaction [0-9a-f]{64} \(\w+\) and did not run it\. /);
    assert.doesNotMatch(error.message, /in a minute/);
    return error.message;
  };
  assert.match(await refusal(Result.txInsufficientBalance()), /\(txInsufficientBalance\).*enough XLM for the network fee.*Add XLM/);
  assert.match(await refusal(Result.txBadSeq()), /\(txBadSeq\).*sent another transaction meanwhile.*latest transactions/);
  assert.match(await refusal(Result.txTooLate()), /\(txTooLate\).*expired.*within 3 minutes/);
  assert.match(await refusal(Result.txInsufficientFee()), /\(txInsufficientFee\).*higher fee.*Try again later/);
  assert.match(await refusal(Result.txMalformed()), /\(txMalformed\).*may give the same answer/);
  assert.match(await refusal(), /\(ERROR\).*may give the same answer/);
});

test("recognises a transaction that ended, even long after it expired", async (t) => {
  const envelope = new TransactionBuilder(new Account(ACCOUNT, "1"), {
    fee: "100",
    networkPassphrase: NETWORK.passphrase,
  })
    .setTimeout(60)
    .build()
    .toXDR();
  for (const validUntil of [NOW + 60, NOW - DAY, NOW - 11 * DAY]) {
    const passed = await serve(t, { getTransaction: ended(envelope, nativeToScVal(null)) });
    assert.equal(await passed.escrow.findOutcome(HASH, validUntil), "passed");
    const failed = await serve(t, { getTransaction: ended(envelope, null) });
    assert.equal(await failed.escrow.findOutcome(HASH, validUntil), "failed");
  }
});

test("only calls a missing transaction expired while the server would know it", async (t) => {
  const now = NOW;
  const outcome = async (validUntil: number, keptSince: number) => {
    const { escrow } = await serve(t, {
      getTransaction: { ...NOT_FOUND, oldestLedgerCloseTime: String(keptSince) },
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

test("leaves 5 minutes between servers before it calls a missing transaction expired", async (t) => {
  const outcome = async (validUntil: number, keptSince: number) => {
    const { escrow } = await serve(t, {
      getTransaction: { ...NOT_FOUND, oldestLedgerCloseTime: String(keptSince) },
    });
    return escrow.findOutcome(HASH, validUntil);
  };
  // It can still pass in a ledger that closes at its last second.
  assert.equal(await outcome(NOW, NOW - DAY), "unknown");
  assert.equal(await outcome(NOW - 1, NOW - DAY), "expired");
  // It was signed up to 180 s before its expiry, by a clock that may be 300 s ahead or behind.
  // "expired" lets the payer pay again: a server that may have forgotten it must not say so.
  assert.equal(await outcome(NOW - 60, NOW - 60 - 480), "expired");
  assert.equal(await outcome(NOW - 60, NOW - 60 - 479), "forgotten");
  assert.equal(await outcome(NOW + 480, NOW - DAY), "unknown");
  assert.equal(await outcome(NOW + 481, NOW - DAY), "forgotten");
});

/** A server that takes a transaction, then answers this about it. */
const taken = (outcome: (transaction: string) => unknown): Answers => {
  let transaction: string;
  return {
    ...READY,
    sendTransaction: (params: { transaction: string }) => {
      ({ transaction } = params);
      return { status: "PENDING", hash: HASH };
    },
    // The network's time is read by asking for a transaction that cannot exist.
    getTransaction: ({ hash }: { hash: string }) => (/^0+$/.test(hash) ? NOT_FOUND : outcome(transaction)),
  };
};

test("returns what the contract returned, or says that the transaction failed", async (t) => {
  const signer = { address: ACCOUNT, sign: async (transaction: string) => transaction };
  const token = TOKENS[0]!.contractId;
  const passed = await serve(t, taken((sent) => ended(sent, nativeToScVal(5n, { type: "i128" }))));
  const { hash, value } = await passed.escrow.release(signer, "express", token);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(value, 5n);

  const claim = contractMap({
    payout: new Address(ACCOUNT).toScVal(),
    release_at: nativeToScVal(NOW, { type: "u64" }),
    sequence: nativeToScVal(2, { type: "u64" }),
  });
  const claimed = await serve(t, taken((sent) => ended(sent, claim)));
  const proof = { package: "express", version: "", integrity: "", signature: new Uint8Array(64) };
  assert.deepEqual((await claimed.escrow.claim(signer, proof)).value, {
    sequence: 2,
    payout: ACCOUNT,
    releaseAt: NOW,
  });

  const failed = await serve(t, taken((sent) => ended(sent, null)));
  await assert.rejects(
    failed.escrow.refund(signer, "express", token),
    (error) => !(error instanceof UnconfirmedError) && /[0-9a-f]{64} failed/.test(String(error)),
  );
  assert.equal(failed.sent.length, 1);
});

test("does not know the result when the server never shows the transaction", async (t) => {
  // The SDK waits a second between two questions: 40 of them would take too long here.
  const wait = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (done: () => void, delay: number, ...rest: []) =>
    wait(done, delay === 1000 ? 0 : delay, ...rest),
  );
  const { escrow, asked, sent } = await serve(t, taken(() => NOT_FOUND), [], [0, 0]);
  let announced: SignedTransaction | undefined;
  await assert.rejects(
    fund(escrow, (transaction) => void (announced = transaction)),
    (error) =>
      error instanceof UnconfirmedError &&
      error.hash === announced?.hash &&
      error.validUntil === announced.validUntil &&
      /is not confirmed yet/.test(error.message),
  );
  assert.equal(sent.length, 1);
  assert.equal(asked.slice(asked.indexOf("sendTransaction") + 1).length, 40);
});

test("does not know the result when the connection drops after the server took it", async (t) => {
  const { escrow, sent } = await serve(t, taken(() => undefined), [], [0, 0]);
  await assert.rejects(fund(escrow, () => {}), UnconfirmedError);
  assert.equal(sent.length, 1);
});

test("sends nothing when the wallet signed another transaction", async (t) => {
  const { asked, escrow } = await serve(t, READY);
  const other = new TransactionBuilder(new Account(ACCOUNT, "1"), {
    fee: "100",
    networkPassphrase: NETWORK.passphrase,
  })
    .setTimeout(60)
    .build();
  const signer = { address: ACCOUNT, sign: async () => other.toXDR() };
  const payments = [{ package: "express", amount: 1n }];
  await assert.rejects(escrow.fund(signer, TOKENS[0]!.contractId, payments), /signed another transaction/);
  assert.equal(asked.includes("sendTransaction"), false);
});

test("refuses a payment to more packages than a transaction can hold, without asking anything", async (t) => {
  const { asked, escrow } = await serve(t, READY);
  const signer = { address: ACCOUNT, sign: async () => assert.fail("asked for a signature") };
  const payments = Array.from({ length: 36 }, (_, index) => ({ package: `package-${index}`, amount: 1n }));
  await assert.rejects(escrow.fund(signer, TOKENS[0]!.contractId, payments), /35 packages at most/);
  assert.deepEqual(asked, []);
});

test("only talks to testnet, and asks again which network it is after a lost answer", async (t) => {
  const other = await serve(t, { ...READY, getNetwork: { passphrase: "other" } });
  await assert.rejects(other.escrow.npmKey(), /127\.0\.0\.1:\d+ is not a testnet server/);
  await assert.rejects(fund(other.escrow, () => {}), /is not a testnet server/);
  assert.deepEqual(new Set(other.asked), new Set(["getNetwork"]));

  const busy = await serve(t, READY, ["getNetwork"]);
  await assert.rejects(busy.escrow.ledgerTime(), ConnectionError);
  assert.equal(await busy.escrow.ledgerTime(), NOW);
  await busy.escrow.ledgerTime();
  assert.equal(busy.asked.filter((method) => method === "getNetwork").length, 2);
});

test("reads what the contract stores", async (t) => {
  const read = async (value: Parameters<typeof simulated>[0]) =>
    (await serve(t, { simulateTransaction: simulated(value) })).escrow;
  const none = await read(nativeToScVal(null));
  assert.equal(await none.getClaim("express"), null);
  assert.equal(await none.getDeposit(ACCOUNT, "express", contractId), null);

  const deposit = contractMap({
    amount: nativeToScVal(7n, { type: "i128" }),
    funded_at: nativeToScVal(NOW, { type: "u64" }),
  });
  assert.deepEqual(await (await read(deposit)).getDeposit(ACCOUNT, "express", contractId), {
    amount: 7n,
    fundedAt: NOW,
  });
  const amount = await read(nativeToScVal(7n, { type: "i128" }));
  assert.equal(await amount.balance("express", contractId), 7n);
  assert.equal(await amount.tokenBalance(ACCOUNT, contractId), 7n);
});

test("explains a refusal of the contract, with commands for the same contract", async (t) => {
  const refused = { simulateTransaction: { latestLedger: 1, error: "HostError: Error(Contract, #8809)" } };
  const { escrow } = await serve(t, { ...READY, ...refused });
  await assert.rejects(escrow.fundFee(ACCOUNT, contractId, []), /Nobody has claimed.*--test-data/);
  const { asked, escrow: sender } = await serve(t, { ...READY, ...refused });
  await assert.rejects(fund(sender, () => {}), /contract error 8809/);
  assert.equal(asked.includes("sendTransaction"), false);
});

test("counts the network's fee for the resources in the fee of a payment", async (t) => {
  const { escrow } = await serve(t, READY);
  // 100,000 to be included, and 100 for the resources of the simulation.
  assert.equal(await escrow.fundFee(ACCOUNT, TOKENS[0]!.contractId, [{ package: "express", amount: 1n }]), 100_100n);
});

/** What a payment changes, as a simulation lists it: the contract's data, then the payer's account. */
function paymentChanges(
  paid: bigint,
  balance: bigint,
  numSubEntries: number,
  ext: xdr.AccountEntryExt = xdr.AccountEntryExt.v0(),
) {
  const { account } = xdr.LedgerEntryData.fromXDR(ACCOUNT_ENTRY.xdr, "base64") as xdr.LedgerEntryDataAccount;
  const entry = (data: xdr.LedgerEntryData) =>
    new xdr.LedgerEntry({ lastModifiedLedgerSeq: 1, data, ext: xdr.LedgerEntryExt.v0() }).toXDR("base64");
  const withBalance = (amount: bigint) =>
    entry(xdr.LedgerEntryData.account(new xdr.AccountEntry({ ...account, balance: amount, numSubEntries, ext })));
  const pot = {
    contract: new Address(contractId).toScAddress(),
    key: nativeToScVal("pot"),
    durability: xdr.ContractDataDurability.persistent,
  };
  const potEntry = new xdr.ContractDataEntry({ ...pot, ext: xdr.ExtensionPoint.v0(), val: nativeToScVal(paid) });
  return [
    {
      type: 1,
      key: xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData(pot)).toXDR("base64"),
      before: null,
      after: entry(xdr.LedgerEntryData.contractData(potEntry)),
    },
    { type: 2, key: ACCOUNT_ENTRY.key, before: withBalance(balance + paid), after: withBalance(balance) },
  ];
}

test("refuses a payment in XLM that leaves too little for the fee, and says how much can be paid", async (t) => {
  const FEE = 100_100n;
  const RESERVE = 5_000_000n;
  /** Pays `amount`, which leaves the account as described. */
  const pay = async (...[amount, ...left]: Parameters<typeof paymentChanges>) => {
    const simulateTransaction = {
      ...simulated(xdr.ScVal.scvVoid()),
      stateChanges: paymentChanges(amount, ...left),
    };
    const { asked, escrow } = await serve(t, { ...READY, simulateTransaction });
    const payments = [{ package: "a", amount: amount - 1n }, { package: "b", amount: 1n }];
    const fee = await escrow.fundFee(ACCOUNT, TOKENS[0]!.contractId, payments).catch((error: unknown) => {
      assert.ok(error instanceof InsufficientBalance);
      return error.message;
    });
    // Nothing more is asked for this.
    assert.deepEqual(asked, ["getNetwork", "simulateTransaction"]);
    return fee;
  };
  // Two entries for the account, one for a trustline.
  assert.equal(await pay(50_000_000n, 3n * RESERVE + FEE, 1), FEE);
  assert.match(String(await pay(50_000_000n, 3n * RESERVE + FEE - 1n, 1)), /can pay 4\.9999999 XLM at most: .*up to 0\.01001 XLM\. Enter a smaller amount/);
  assert.match(String(await pay(50_000_000n, 3n * RESERVE, 1)), /can pay 4\.98999 XLM at most/);
  assert.match(String(await pay(FEE, 2n * RESERVE, 0)), /too little XLM to pay anything.*Add XLM/);

  // Two sponsored entries, one sponsoring, and an offer that may sell 7 stroops.
  const ext = xdr.AccountEntryExt.v1(
    new xdr.AccountEntryExtensionV1({
      liabilities: new xdr.Liabilities({ buying: 9n, selling: 7n }),
      ext: xdr.AccountEntryExtensionV1Ext.v2(
        new xdr.AccountEntryExtensionV2({
          numSponsored: 2,
          numSponsoring: 1,
          signerSponsoringIDs: [],
          ext: xdr.AccountEntryExtensionV2Ext.v0(),
        }),
      ),
    }),
  );
  assert.equal(await pay(50_000_000n, 3n * RESERVE + 7n + FEE, 2, ext), FEE);
  assert.match(String(await pay(50_000_000n, 3n * RESERVE + 6n + FEE, 2, ext)), /can pay 4\.9999999 XLM at most/);
});

test("lists what happened to a package from every page, the newest first", async (t) => {
  const symbol = (name: string) => nativeToScVal(name, { type: "symbol" });
  const name = nativeToScVal("express", { type: "string" });
  const account = new Address(ACCOUNT).toScVal();
  const amount = nativeToScVal(5n, { type: "i128" });
  const money = { amount, token: new Address(contractId).toScVal() };
  const pages = [
    [listedEvent("1", contractId, [symbol("funded"), name, account], contractMap(money))],
    [],
    [
      listedEvent(
        "2",
        contractId,
        [symbol("claimed"), name],
        contractMap({
          payout: account,
          release_at: nativeToScVal(NOW, { type: "u64" }),
          sequence: nativeToScVal(3, { type: "u64" }),
        }),
      ),
      listedEvent("3", contractId, [symbol("released"), name], contractMap({ ...money, payout: account })),
    ],
  ];
  const starts: unknown[] = [];
  const { escrow } = await serve(t, {
    getHealth: HEALTH,
    getEvents: (params: { startLedger?: number }) => {
      starts.push(params.startLedger);
      return eventPage([50, 99, 100][starts.length - 1]!, pages[starts.length - 1]!);
    },
  });
  assert.deepEqual(await escrow.history("express"), {
    since: NOW - 7 * DAY,
    events: [
      { hash: "3", time: NOW, type: "released", payout: ACCOUNT, token: contractId, amount: 5n },
      { hash: "2", time: NOW, type: "claimed", sequence: 3, payout: ACCOUNT, releaseAt: NOW },
      { hash: "1", time: NOW, type: "funded", payer: ACCOUNT, token: contractId, amount: 5n },
    ],
  });
  // Only the first page starts at a ledger; the others follow its cursor.
  assert.deepEqual(starts, [21, undefined, undefined]);
});

test("gives up on a package with too many pages of events", async (t) => {
  const { asked, escrow } = await serve(t, {
    getHealth: HEALTH,
    getEvents: () => eventPage(50, []),
  });
  await assert.rejects(escrow.history("express"), /too much recent activity/);
  assert.equal(asked.filter((method) => method === "getEvents").length, 30);
});
