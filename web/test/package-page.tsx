/** Opens the page of a package, and says what its tests share. */
import { afterEach } from "node:test";
import { cleanup } from "@testing-library/preact";
import { XLM } from "../../cli/src/core/deployments.ts";
import { UnconfirmedError } from "../../cli/src/core/user-error.ts";
import { PackagePage } from "../src/package-page.tsx";
import type { Mode } from "../src/mode.ts";
import type { Wallet } from "../src/wallet.ts";
import {
  BOB,
  HASH,
  LEDGER_TIME,
  renderPage,
  SIGNED,
  stubEscrow,
  stubMode,
  stubWallet,
  type EscrowStub,
} from "./stubs.tsx";

/** 5 XLM. */
export const AMOUNT = 5_0000000n;
/** A claim whose delay is over. */
export const RIPE_CLAIM = { sequence: 1, payout: BOB, releaseAt: LEDGER_TIME - 60 };
/** Its transaction was sent, and the answer never came. */
export const LOST = new UnconfirmedError("The connection dropped.", HASH, SIGNED.validUntil);
/** The page must not need a press on "Refresh", only the time that passes: longer than its clock's step. */
export const SOON = { timeout: 4000 };

/** Opens the page of a package, `express` by default, which 5 XLM wait for unless `replaced` says otherwise. */
export function openPackagePage(
  replaced: Partial<EscrowStub> = {},
  {
    wallet = stubWallet(),
    name = "express",
    ...mode
  }: Partial<Mode> & { wallet?: Wallet | null; name?: string } = {},
) {
  const openedAt = performance.now();
  const escrow = stubEscrow({ balance: inXlm(AMOUNT, 0n), ...replaced });
  const page = renderPage(<PackagePage mode={stubMode(escrow, mode)} name={name} />, wallet);
  return {
    ...page,
    /** How long the page has been open, in milliseconds: it asked for the network's time at once. */
    age: () => performance.now() - openedAt,
  };
}

/** Answers a question about a token: `answer` for XLM, `other` for the rest. */
function inXlm<T>(answer: T, other: T) {
  return async (_name: string, token: string) => (token === XLM.contractId ? answer : other);
}

/** What the contract says of an account that paid 5 XLM. */
export const paidAt = (fundedAt: number): EscrowStub["getDeposit"] => async (_payer, name, token) =>
  inXlm({ amount: AMOUNT, fundedAt }, null)(name, token);

afterEach(() => {
  cleanup();
  localStorage.clear();
});
