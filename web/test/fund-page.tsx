/** Opens the pay page, fills it in, and notes every payment it asks for. */
import { afterEach, beforeEach } from "node:test";
import { act, cleanup, fireEvent, screen } from "@testing-library/preact";
import type { Payment, StandingClaim } from "../../cli/src/core/contract-values.ts";
import { FundPage } from "../src/fund-page.tsx";
import type { Mode } from "../src/mode.ts";
import type { Wallet } from "../src/wallet.ts";
import {
  BOB,
  LEDGER_TIME,
  renderPage,
  SIGNED,
  stubEscrow,
  stubMode,
  stubWallet,
  type EscrowStub,
} from "./stubs.tsx";

/** Where the browser keeps the payment under way. */
export const PENDING_KEY = "bumptip:pending";
const PACKAGE_JSON = JSON.stringify({
  dependencies: { express: "^5.3.0", react: "^19.3.0", local: "workspace:*" },
});
/** A payment of another tab. */
export const PENDING = { ...SIGNED, total: "7 XLM", packages: ["left-pad"] };
export const CLAIM: StandingClaim = { sequence: 1, payout: BOB, releaseAt: LEDGER_TIME + 3600 };

export const button = (name: string | RegExp) => screen.getByRole("button", { name });
export const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });
export const type = (label: string, value: string) =>
  fireEvent.input(screen.getByLabelText(label), { target: { value } });

/** What each call to `fund` was asked to send. */
export let sent: { payer: string; token: string; payments: Payment[] }[];

/** Opens the page. Every payment is noted in `sent` before `replaced.fund` answers. */
export function openFundPage(
  replaced: Partial<EscrowStub> = {},
  {
    wallet = stubWallet(),
    name,
    ...mode
  }: Partial<Mode> & { wallet?: Wallet | null; name?: string } = {},
) {
  const escrow = stubEscrow(replaced);
  const { fund } = escrow;
  escrow.fund = (signer, token, payments) => {
    sent.push({ payer: signer.address, token, payments });
    return fund(signer, token, payments);
  };
  return renderPage(<FundPage mode={stubMode(escrow, mode)} name={name} />, wallet);
}

export async function listPackages(text = PACKAGE_JSON) {
  type("Your package.json", text);
  fireEvent.click(button("List packages"));
  await screen.findByRole("heading", { name: /to pay$/ });
}

export async function openReview() {
  await listPackages();
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
}

/** Lets every answer that is ready reach the page. */
export const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

beforeEach(() => {
  sent = [];
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});
