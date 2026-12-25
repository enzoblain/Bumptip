/** What reaches the contract: a wrong method or two swapped arguments would send money elsewhere, or nowhere. */
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Address, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk/base";
import {
  ACCOUNT,
  eventPage,
  HEALTH,
  READY,
  simulated,
  startStellarServer,
} from "../../test/stellar-server.ts";
import { NETWORK, TEST_DEPLOYMENT, TOKENS } from "./deployments.ts";
import { Escrow } from "./escrow.ts";
import { UnconfirmedError } from "./user-error.ts";

const { contractId } = TEST_DEPLOYMENT;
const TOKEN = TOKENS[1]!.contractId;

/** Reads the call that a transaction makes. */
function readCall(envelope: string) {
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

/** Returns the calls that were signed and sent. The server never tells their result. */
async function sentBy(t: TestContext, send: (escrow: Escrow, signer: Parameters<Escrow["fund"]>[0]) => Promise<unknown>) {
  const { sent, url } = await startStellarServer(t, READY);
  const signer = { address: ACCOUNT, sign: async (transaction: string) => transaction };
  await assert.rejects(send(new Escrow(contractId, url), signer), UnconfirmedError);
  return sent.map(readCall);
}

test("sends each call with its arguments in the contract's order", async (t) => {
  const payments = [
    { package: "express", amount: 2n },
    { package: "@babel/core", amount: 1n },
  ];
  assert.deepEqual(await sentBy(t, (escrow, signer) => escrow.fund(signer, TOKEN, payments)), [
    { contract: contractId, method: "fund", args: [ACCOUNT, TOKEN, payments] },
  ]);

  const signature = new Uint8Array(64).fill(7);
  const proof = { package: "express", version: "a version", integrity: "an integrity", signature };
  const [claim] = await sentBy(t, (escrow, signer) => escrow.claim(signer, proof));
  assert.deepEqual(
    { ...claim, args: claim!.args.map((argument) => (argument instanceof Uint8Array ? [...argument] : argument)) },
    { contract: contractId, method: "claim", args: ["express", "a version", "an integrity", [...signature]] },
  );

  assert.deepEqual(await sentBy(t, (escrow, signer) => escrow.release(signer, "express", TOKEN)), [
    { contract: contractId, method: "release", args: ["express", TOKEN] },
  ]);
  assert.deepEqual(await sentBy(t, (escrow, signer) => escrow.refund(signer, "express", TOKEN)), [
    { contract: contractId, method: "refund", args: [ACCOUNT, "express", TOKEN] },
  ]);
});

test("asks the contract the right question, and the token for an account's balance", async (t) => {
  const calls: unknown[] = [];
  const { url } = await startStellarServer(t, {
    simulateTransaction: ({ transaction }: { transaction: string }) => {
      calls.push(readCall(transaction));
      return simulated(xdr.ScVal.scvVoid());
    },
  });
  const escrow = new Escrow(contractId, url);
  await escrow.npmKey();
  await escrow.getClaim("express");
  await escrow.balance("express", TOKEN);
  await escrow.getDeposit(ACCOUNT, "express", TOKEN);
  await escrow.tokenBalance(ACCOUNT, TOKEN);
  await escrow.fundFee(ACCOUNT, TOKEN, [{ package: "express", amount: 1n }]);
  assert.deepEqual(calls, [
    { contract: contractId, method: "npm_key", args: [] },
    { contract: contractId, method: "get_claim", args: ["express"] },
    { contract: contractId, method: "balance", args: ["express", TOKEN] },
    { contract: contractId, method: "get_deposit", args: [ACCOUNT, "express", TOKEN] },
    { contract: TOKEN, method: "balance", args: [ACCOUNT] },
    { contract: contractId, method: "fund", args: [ACCOUNT, TOKEN, [{ package: "express", amount: 1n }]] },
  ]);
});

test("asks for every kind of event of one package", async (t) => {
  const asked: unknown[] = [];
  const { url } = await startStellarServer(t, {
    getHealth: HEALTH,
    getEvents: ({ filters }: { filters: { contractIds: string[]; topics: string[][] }[] }) => {
      for (const { contractIds, topics } of filters) {
        const read = (topic: string) =>
          topic === "*" ? topic : (scValToNative(xdr.ScVal.fromXDR(topic, "base64")) as string);
        asked.push({ contractIds, topics: topics.map((topic) => topic.map(read)) });
      }
      return eventPage(100, []);
    },
  });
  await new Escrow(contractId, url).history("express");
  assert.deepEqual(asked, [
    {
      contractIds: [contractId],
      topics: [
        ["claimed", "express"],
        ["released", "express"],
        ["funded", "express", "*"],
        ["refunded", "express", "*"],
      ],
    },
  ]);
});
