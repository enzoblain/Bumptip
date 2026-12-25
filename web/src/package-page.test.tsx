import "../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, fireEvent, screen } from "@testing-library/preact";
import { TOKENS } from "../../cli/src/core/deployments.ts";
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
} from "../test/stubs.tsx";
import { PackagePage } from "./package-page.tsx";

const XLM = TOKENS.find(({ symbol }) => symbol === "XLM")!;
const AMOUNT = 5_0000000n;
/** The page must not need a press on "Refresh", only the time that passes: longer than its clock's step. */
const SOON = { timeout: 4000 };

/** When the page first asked for the network's time, on this computer's clock. */
let askedAt: number;

/** Fails if the page says that 2 seconds passed before they did. */
const assertNotEarly = () => {
  const passed = performance.now() - askedAt;
  assert.ok(passed >= 2000, `the button appeared after ${Math.round(passed)} ms`);
};

/** Opens the page of a package that 5 XLM wait for. */
function openPage(replaced: Partial<EscrowStub>) {
  const escrow = stubEscrow({
    balance: async (_name, token) => (token === XLM.contractId ? AMOUNT : 0n),
    ...replaced,
  });
  askedAt = performance.now();
  renderPage(<PackagePage mode={stubMode(escrow)} name="express" />, stubWallet());
}

const paidAt = (fundedAt: number): EscrowStub["getDeposit"] => async (_payer, _name, token) =>
  token === XLM.contractId ? { amount: AMOUNT, fundedAt } : null;

afterEach(cleanup);

test("the refund button appears by itself when its date passes", async () => {
  const { refundPeriod } = stubMode(stubEscrow()).deployment;
  openPage({ getDeposit: paidAt(LEDGER_TIME + 2 - refundPeriod) });
  await screen.findByText(/You can take it back from/);
  assert.ok(!screen.queryByRole("button", { name: "Take back 5 XLM" }));
  const refund = await screen.findByRole("button", { name: "Take back 5 XLM" }, SOON);
  assertNotEarly();
  fireEvent.click(refund);
  await screen.findByText("The money is back in your account");
});

test("the release button appears by itself when the delay ends, and stays", async () => {
  let readings = 0;
  openPage({
    getClaim: async () => ({ sequence: 1, payout: BOB, releaseAt: LEDGER_TIME + 2 }),
    // The page reads again at the end of the delay, before the network closed a ledger.
    ledgerTime: async () => LEDGER_TIME + (readings++ === 0 ? 0 : 1),
  });
  await screen.findByText(/left, until/);
  assert.ok(!screen.queryByRole("button", { name: "Send 5 XLM" }));
  await screen.findByRole("button", { name: "Send 5 XLM" }, SOON);
  assertNotEarly();
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(readings, 2);
  assert.ok(screen.queryByRole("button", { name: "Send 5 XLM" }));
});

test("two presses on a refund at once ask for one", async () => {
  let refunds = 0;
  openPage({
    getDeposit: paidAt(1),
    refund: async (signer) => {
      refunds++;
      signer.beforeSend?.(SIGNED);
      return { hash: HASH, value: AMOUNT };
    },
  });
  const refund = await screen.findByRole("button", { name: "Take back 5 XLM" });
  fireEvent.click(refund);
  fireEvent.click(refund);
  await screen.findByText("The money is back in your account");
  assert.equal(refunds, 1);
});
