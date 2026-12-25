import assert from "node:assert/strict";
import { test } from "node:test";
import { Account, Asset, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk/base";
import { NETWORK } from "../../cli/src/core/deployments.ts";
import { connectVarial, createThrowaway, type Varial } from "./wallet.ts";

const ADDRESS = Keypair.random().publicKey();
const PUBLIC_NETWORK = "Public Global Stellar Network ; September 2015";

/** Stands for the extension: the real one cannot run in tests. */
function stub(changes: Partial<Varial> = {}): Varial {
  return {
    isConnected: async () => ({ isConnected: true }),
    requestAccess: async () => ({ address: ADDRESS }),
    getNetworkDetails: async () => ({
      network: "TESTNET",
      networkUrl: "",
      networkPassphrase: NETWORK.passphrase,
    }),
    signTransaction: async (xdr) => ({ signedTxXdr: `signed ${xdr}`, signerAddress: ADDRESS }),
    ...changes,
  };
}

test("signs with Varial on testnet", async () => {
  const wallet = await connectVarial(stub());
  assert.equal(wallet.address, ADDRESS);
  assert.equal(await wallet.sign("xdr"), "signed xdr");
});

test("explains a missing or locked extension", async () => {
  await assert.rejects(
    connectVarial(stub({ isConnected: async () => ({ isConnected: false }) })),
    /varialwallet\.com/,
  );
  const error = { code: -4, message: "declined" };
  await assert.rejects(
    connectVarial(stub({ requestAccess: async () => ({ address: "", error }) })),
    /did not share an account/,
  );
});

test("refuses another network, even chosen after the connection", async () => {
  let networkPassphrase = PUBLIC_NETWORK;
  const extension = stub({
    getNetworkDetails: async () => ({ network: "", networkUrl: "", networkPassphrase }),
  });
  await assert.rejects(connectVarial(extension), /not on testnet/);
  networkPassphrase = NETWORK.passphrase;
  const wallet = await connectVarial(extension);
  networkPassphrase = PUBLIC_NETWORK;
  await assert.rejects(wallet.sign("xdr"), /not on testnet/);
});

test("explains a declined signature and another account", async () => {
  const answer = { signedTxXdr: "", signerAddress: "" };
  const failing = (code: number) =>
    stub({ signTransaction: async () => ({ ...answer, error: { code, message: "" } }) });
  await assert.rejects((await connectVarial(failing(-4))).sign("xdr"), /declined.*Nothing was sent/);
  await assert.rejects((await connectVarial(failing(-1))).sign("xdr"), /could not sign/);
  const other = stub({
    signTransaction: async () => ({ signedTxXdr: "x", signerAddress: Keypair.random().publicKey() }),
  });
  await assert.rejects((await connectVarial(other)).sign("xdr"), /another account/);
});

test("creates a throwaway account that signs, and only if friendbot funds it", async () => {
  const urls: string[] = [];
  const wallet = await createThrowaway(async (url) => {
    urls.push(url);
    return new Response("{}");
  });
  assert.deepEqual(urls, [`https://friendbot.stellar.org/?addr=${wallet.address}`]);
  const transaction = new TransactionBuilder(new Account(wallet.address, "0"), {
    fee: "100",
    networkPassphrase: NETWORK.passphrase,
  })
    .addOperation(Operation.payment({ destination: ADDRESS, asset: Asset.native(), amount: "1" }))
    .setTimeout(60)
    .build();
  const signed = TransactionBuilder.fromXDR(await wallet.sign(transaction.toXDR()), NETWORK.passphrase);
  const signature = signed.signatures[0]!.signature.value;
  assert.ok(Keypair.fromPublicKey(wallet.address).verify(transaction.hash(), signature));

  await assert.rejects(createThrowaway(async () => new Response("", { status: 429 })), /Friendbot/);
  await assert.rejects(createThrowaway(() => Promise.reject(new TypeError("offline"))), /Friendbot/);
});
