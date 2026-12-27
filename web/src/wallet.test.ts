import assert from "node:assert/strict";
import { test } from "node:test";
import { Account, Asset, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk/base";
import { NETWORK } from "bumptip/core/deployments.ts";
import { stubTestnet } from "../test/testnet.ts";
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
  const asked: unknown[] = [];
  const wallet = await connectVarial(
    stub({
      signTransaction: async (xdr, options) => {
        asked.push(options);
        return { signedTxXdr: `signed ${xdr}`, signerAddress: ADDRESS };
      },
    }),
  );
  assert.equal(wallet.address, ADDRESS);
  assert.equal(await wallet.sign("xdr"), "signed xdr");
  // Without the address, Varial signs with whichever account is selected in it by then.
  assert.deepEqual(asked, [{ networkPassphrase: NETWORK.passphrase, address: ADDRESS }]);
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

test("creates a throwaway account that signs, and only if friendbot funds it", async (t) => {
  const urls: string[] = [];
  let status = 200;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    return new Response("{}", { status });
  });
  const wallet = await createThrowaway(async () => true, []);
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

  status = 429;
  await assert.rejects(createThrowaway(async () => false, []), /Friendbot/);
});

test("by default, asks the network for the account, and tries 3 times", async (t) => {
  const waits: (number | undefined)[] = [];
  const { setTimeout: start } = globalThis;
  t.mock.method(globalThis, "setTimeout", (run: () => void, delay?: number) => {
    waits.push(delay);
    return start(run, 0);
  });
  const asked = stubTestnet(t, false, false);
  await assert.rejects(createThrowaway(), /did not fund the account/);
  assert.equal(asked.length, 3);
  assert.deepEqual(waits, [2000, 5000]);
  // Its answer was lost, but the network shows the account.
  stubTestnet(t, false, true);
  assert.equal((await createThrowaway()).kind, "throwaway");
});
