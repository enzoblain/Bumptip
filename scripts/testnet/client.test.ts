import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import {
  Account,
  Keypair,
  Operation,
  Asset,
  TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import { NETWORK } from "../../cli/src/core/deployments.ts";
import { keypairSigner } from "../../cli/src/signer.ts";
import { readReason, Testnet } from "./client.ts";

const signer = keypairSigner(Keypair.random());
const transaction = new TransactionBuilder(new Account(signer.address, "1"), {
  fee: "100",
  networkPassphrase: NETWORK.passphrase,
})
  .addOperation(Operation.payment({ destination: signer.address, asset: Asset.native(), amount: "1" }))
  .setTimeout(60)
  .build();

/** Starts a server that gives these statuses in turn, null being a lost connection, and lists what it was sent. */
async function serve(t: TestContext, statuses: (string | null)[]) {
  const sent: string[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const { id, params } = JSON.parse(body) as { id: number; params: { transaction: string } };
    sent.push(params.transaction);
    const status = statuses[sent.length - 1];
    if (status) response.end(JSON.stringify({ jsonrpc: "2.0", id, result: { status, hash: "" } }));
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

test("asks for the result when a refusal follows a lost answer", async (t) => {
  // The first attempt used the sequence number, so the second one is refused.
  const { testnet } = await serve(t, [null, "ERROR"]);
  assert.equal((await testnet.submit(signer, transaction)).passed, true);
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
