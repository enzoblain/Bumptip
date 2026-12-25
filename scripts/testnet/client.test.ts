import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import {
  Account,
  Asset,
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import { toHex } from "../../cli/src/core/bytes.ts";
import { NETWORK } from "../../cli/src/core/deployments.ts";
import { ACCOUNT, NOW, READY, startStellarServer } from "../../cli/test/stellar-server.ts";
import { keypairSigner } from "../../cli/src/core/signer.ts";
import { readReason, Testnet } from "./client.ts";

const signer = keypairSigner(Keypair.random());
const transaction = new TransactionBuilder(new Account(signer.address, "1"), {
  fee: "100",
  networkPassphrase: NETWORK.passphrase,
})
  .addOperation(Operation.payment({ destination: signer.address, asset: Asset.native(), amount: "1" }))
  .setTimeout(60)
  .build();

/** Starts a server that gives these statuses in turn, null being a lost connection and "429" a refusal, and lists what it was sent. */
async function serve(t: TestContext, statuses: (string | null)[]) {
  const sent: string[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const { id, params } = JSON.parse(body) as { id: number; params: { transaction: string } };
    sent.push(params.transaction);
    const status = statuses[sent.length - 1];
    if (status === "429") response.writeHead(429).end();
    else if (status) response.end(JSON.stringify({ jsonrpc: "2.0", id, result: { status, hash: "" } }));
    else response.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const testnet = new Testnet(`http://127.0.0.1:${port}`, [0, 0]);
  // The answer to the poll has a large format of its own: only sending is tested here.
  testnet.server.pollTransaction = async () => ({ status: "SUCCESS", resultXdr: {} }) as never;
  return { sent, testnet };
}

test("sends the very same transaction again when the server is busy or lost", async (t) => {
  const { sent, testnet } = await serve(t, ["TRY_AGAIN_LATER", null, "PENDING"]);
  assert.equal((await testnet.submit(signer, transaction)).passed, true);
  assert.equal(sent.length, 3);
  assert.equal(new Set(sent).size, 1);
});

test("never calls a transaction sent when the server turned it away", async (t) => {
  const { sent, testnet } = await serve(t, ["429", "429", "429"]);
  await assert.rejects(testnet.submit(signer, transaction), /did not take transaction/);
  assert.equal(sent.length, 3);
  const busyOnce = await serve(t, ["429", "PENDING"]);
  assert.equal((await busyOnce.testnet.submit(signer, transaction)).passed, true);
  assert.equal(new Set(busyOnce.sent).size, 1);
});

test("asks for the result whatever follows a lost answer", async (t) => {
  // The first attempt used the sequence number, so the second one is refused.
  for (const statuses of [
    [null, "ERROR"],
    [null, "TRY_AGAIN_LATER", "TRY_AGAIN_LATER"],
    [null, null, null],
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
    testnet.server.pollTransaction = poll;
    await assert.rejects(testnet.submit(signer, transaction), unknown);
  }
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

test("refuses a server of another network", async () => {
  const testnet = new Testnet("http://127.0.0.1:1", []);
  testnet.server.getNetwork = async () => ({ passphrase: "Public" }) as never;
  await assert.rejects(testnet.requireTestnet(), /not a testnet one/);
  testnet.server.getNetwork = async () => ({ passphrase: NETWORK.passphrase }) as never;
  await testnet.requireTestnet();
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
