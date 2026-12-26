/** Stands in for npm, the contract and the wallet, at the edge of the app. */
import { afterEach } from "node:test";
import { act, configure, getConfig, render } from "@testing-library/preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { TOKENS, type Deployment } from "../../cli/src/core/deployments.ts";
import type { Escrow } from "../../cli/src/core/escrow.ts";
import type { Signer } from "../../cli/src/core/signer.ts";
import type { Mode } from "../src/mode.ts";
import type { Wallet } from "../src/wallet.ts";
import { WalletContext } from "../src/wallet-context.ts";

// The first page of a file loads everything the others reuse: on a busy
// computer, it can take longer than the default, which the next ones keep.
const { asyncUtilTimeout } = getConfig();
configure({ asyncUtilTimeout: 5000 });
afterEach(() => configure({ asyncUtilTimeout }));

/** The network's time when a test starts: far from this computer's, which must not be used. */
export const LEDGER_TIME = 2_000_000_000;
/** The token that is not XLM. */
export const USDC = TOKENS.find(({ symbol }) => symbol === "USDC")!;
export const HASH = "ab".repeat(32);
export const ALICE = "GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR";
export const BOB = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
export const SIGNED = { hash: HASH, validUntil: LEDGER_TIME + 180 };

/** What a page asks the contract. */
export type EscrowStub = {
  [Method in Exclude<keyof Escrow, "claim" | "accountExists">]: Escrow[Method];
};

/** A contract without claims, where every payment passes. Tests replace what they are about. */
export function stubEscrow(replaced: Partial<EscrowStub> = {}): EscrowStub {
  const send = async (signer: Signer) => {
    await signer.sign("transaction");
    signer.beforeSend?.(SIGNED);
  };
  return {
    npmKey: async () => new Uint8Array(65),
    ledgerTime: async () => LEDGER_TIME,
    getClaim: async () => null,
    getDeposit: async () => null,
    balance: async () => 0n,
    tokenBalance: async () => 10_000_0000000n,
    fundFee: async () => 100_000n,
    history: async () => ({ since: LEDGER_TIME - 86_400, events: [] }),
    findOutcome: async () => "unknown",
    fund: async (signer) => {
      await send(signer);
      return { hash: HASH, value: null };
    },
    refund: async (signer) => {
      await send(signer);
      return { hash: HASH, value: 1n };
    },
    release: async (signer) => {
      await send(signer);
      return { hash: HASH, value: 1n };
    },
    ...replaced,
  };
}

/** What a test replaces in the mode. `isPublic` is `findPackage` for the tests that need no link. */
export type ModeStub = Partial<Mode> & { isPublic?(name: string): Promise<boolean> };

/** The app's default mode, with every package public on npm. */
export function stubMode(
  escrow: EscrowStub,
  { isPublic = async () => true, ...replaced }: ModeStub = {},
): Mode {
  const deployment: Deployment = {
    contractId: "stub",
    deployTransaction: HASH,
    registryPublicKey: "",
    claimDelay: 86_400,
    refundPeriod: 180 * 86_400,
    rotationDelay: 0,
  };
  return {
    testData: false,
    deployment,
    // The class also has private fields, which no page can reach.
    escrow: escrow as Escrow,
    sample: "{}",
    findPackage: async (name) => ((await isPublic(name)) ? { authorPage: null } : null),
    findClaim: async () => null,
    ...replaced,
  };
}

/** An account that signs everything it is asked to. */
export function stubWallet(address = ALICE, sign: Wallet["sign"] = async (text) => text): Wallet {
  return { kind: "varial", address, sign };
}

/** Renders a page with a connected account. `connect` changes it, as the wallet panel does. */
export function renderPage(page: ComponentChildren, wallet: Wallet | null) {
  let connect: (wallet: Wallet | null) => void;
  function Connected() {
    const [current, setCurrent] = useState(wallet);
    connect = setCurrent;
    return (
      <WalletContext.Provider value={{ wallet: current, setWallet: setCurrent }}>
        {page}
      </WalletContext.Provider>
    );
  }
  const view = render(<Connected />);
  return { ...view, connect: (next: Wallet | null) => connect(next) };
}

/** A promise that a test settles when it wants: an answer that takes its time. */
export function deferred<T>() {
  return Promise.withResolvers<T>();
}

/** Lets every answer that is ready reach the page. */
export const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
