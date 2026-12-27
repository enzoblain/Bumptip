import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  Account,
  Asset,
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import { Server } from "@stellar/stellar-sdk/rpc";
import { toHex } from "../../cli/src/core/bytes.ts";
import { NETWORK } from "../../cli/src/core/deployments.ts";
import { keypairSigner } from "../../cli/src/core/signer.ts";
import { ACCOUNT, NOW, READY, startStellarServer, TIMED_OUT, TURNED_AWAY } from "../../cli/test/stellar-server.ts";
import { ConnectionError } from "../../cli/src/core/user-error.ts";
import { readReason, Testnet } from "./client.ts";

const signer = keypairSigner(Keypair.random());
const transaction = new TransactionBuilder(new Account(signer.address, "1"), {
  fee: "100",
  networkPassphrase: NETWORK.passphrase,
})
  .addOperation(Operation.payment({ destination: signer.address, asset: Asset.native(), amount: "1" }))
  .setTimeout(60)
  .build();

/** Has the result of any transaction asked for from now on come from `poll`. */
function givePoll(t: TestContext, poll: Server["pollTransaction"]) {
  t.mock.method(Server.prototype, "pollTransaction", poll);
}

/** Starts a server that gives these statuses in turn, null being a lost connection, and lists what it was sent. */
async function serve(t: TestContext, statuses: (string | symbol | null)[]) {
  const left = [...statuses];
  const { sent, url } = await startStellarServer(t, {
    sendTransaction: () => {
      const status = left.shift();
      return typeof status === "string" ? { status, hash: "" } : (status ?? undefined);
    },
  });
  // The answer to the poll has a large format of its own: only sending is tested here.
  givePoll(t, async () => ({ status: "SUCCESS", resultXdr: {} }) as never);
  return { sent, testnet: new Testnet(url, [0, 0]) };
}

test("sends the very same transaction again when the server is busy or lost", async (t) => {
  const { sent, testnet } = await serve(t, ["TRY_AGAIN_LATER", null, "PENDING"]);
  assert.equal((await testnet.submit(signer, transaction)).passed, true);
  assert.equal(sent.length, 3);
  assert.equal(new Set(sent).size, 1);
});

test("never calls a transaction sent when the server turned it away", async (t) => {
  const { sent, testnet } = await serve(t, [TURNED_AWAY, TURNED_AWAY, TURNED_AWAY]);
  await assert.rejects(testnet.submit(signer, transaction), /did not take transaction/);
  assert.equal(sent.length, 3);
  const busyOnce = await serve(t, [TURNED_AWAY, "PENDING"]);
  assert.equal((await busyOnce.testnet.submit(signer, transaction)).passed, true);
  assert.equal(new Set(busyOnce.sent).size, 1);
});

test("sends nothing when another transaction than the one given was signed", async (t) => {
  const { sent, testnet } = await serve(t, ["PENDING"]);
  const other = new TransactionBuilder(new Account(signer.address, "7"), { fee: "100", networkPassphrase: NETWORK.passphrase })
    .setTimeout(60)
    .build();
  const careless = { address: signer.address, sign: async () => other.toXDR() };
  await assert.rejects(testnet.submit(careless, transaction), /signed another transaction/);
  assert.deepEqual(sent, []);
});

test("asks for the result whatever follows a lost answer", async (t) => {
  // The first attempt used the sequence number, so the second one is refused.
  for (const statuses of [
    [null, "ERROR"],
    [null, "TRY_AGAIN_LATER", "TRY_AGAIN_LATER"],
    [null, null, null],
    [TIMED_OUT, "ERROR"],
    [TIMED_OUT, TIMED_OUT, TIMED_OUT],
  ]) {
    const { testnet } = await serve(t, statuses);
    assert.equal((await testnet.submit(signer, transaction)).passed, true);
  }
});

test("says that a transaction was sent, with its hash, when its result does not come", async (t) => {
  const unknown = new RegExp(`${toHex(transaction.hash())} was sent, but its result is unknown`);
  for (const poll of [
    async () => ({ status: "NOT_FOUND" }) as never,
    async () => Promise.reject(new Error("lost")),
  ]) {
    const { testnet } = await serve(t, ["PENDING"]);
    givePoll(t, poll);
    await assert.rejects(testnet.submit(signer, transaction), unknown);
  }
});

test("waits for a result until the transaction has expired", async (t) => {
  const { testnet } = await serve(t, ["PENDING"]);
  let attempts = 0;
  // One attempt a second.
  givePoll(t, async (_, options) => {
    attempts = options!.attempts!;
    return { status: "SUCCESS", resultXdr: {} } as never;
  });
  await testnet.submit(signer, transaction);
  assert.ok(attempts > 120, `${attempts} attempts`);
});

test("stops after a refusal, and after its last attempt", async (t) => {
  const refused = await serve(t, ["ERROR", "PENDING"]);
  await assert.rejects(refused.testnet.submit(signer, transaction), /refused/);
  assert.equal(refused.sent.length, 1);
  const busy = await serve(t, Array(9).fill("TRY_AGAIN_LATER"));
  await assert.rejects(busy.testnet.submit(signer, transaction), /too busy/);
  assert.equal(busy.sent.length, 3);
});

test("reads the first error of a transaction's log", () => {
  const log = (error: object) => JSON.stringify([{ topics: [{ symbol: "error" }, { error }] }, { error: { value: "other" } }]);
  assert.equal(readReason(log({ crypto: "invalid_input" })), "Crypto, InvalidInput");
  assert.equal(readReason(log({ contract: 8808 })), "Contract, #8808");
  assert.equal(readReason("[]"), null);
});

test("asks and sends nothing on another network, and hides the server's address", async (t) => {
  const { asked, url } = await startStellarServer(t, { ...READY, getNetwork: { passphrase: "Public" } });
  const testnet = new Testnet(`${url}/secret-access-key`, []);
  await assert.rejects(testnet.build(ACCOUNT, Operation.extendFootprintTtl({ extendTo: 10 })), /is not a testnet server/);
  await assert.rejects(testnet.submit(signer, transaction), /is not a testnet server/);
  assert.deepEqual([...new Set(asked)], ["getNetwork"]);

  const silent = new Testnet("http://127.0.0.1:1/secret-access-key", []);
  await assert.rejects(silent.build(ACCOUNT, Operation.extendFootprintTtl({ extendTo: 10 })), (error) => {
    assert.ok(error instanceof ConnectionError);
    assert.doesNotMatch(error.message, /secret-access-key/);
    return true;
  });
});

test("builds a transaction with the resources it is given, dated with the network's time", async (t) => {
  const { url } = await startStellarServer(t, READY);
  const testnet = new Testnet(url, []);
  const operation = Operation.extendFootprintTtl({ extendTo: 10 });
  const resources = new SorobanDataBuilder().setResourceFee(700).build();
  const built = await testnet.build(ACCOUNT, operation, resources);
  assert.equal(built.timeBounds?.maxTime, String(NOW + 120));
  assert.equal(built.fee, "100700");
  const prepared = await testnet.simulate(ACCOUNT, operation);
  assert.ok(prepared.error === null);
  assert.equal(prepared.transaction.fee, "100100");
});
