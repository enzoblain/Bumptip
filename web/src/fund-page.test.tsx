import "../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/preact";
import type { Payment, Receipt, StandingClaim } from "../../cli/src/core/escrow.ts";
import { TOKENS } from "../../cli/src/core/deployments.ts";
import { ConnectionError, UserError } from "../../cli/src/core/user-error.ts";
import {
  ALICE,
  BOB,
  deferred,
  HASH,
  LEDGER_TIME,
  renderPage,
  SIGNED,
  stubEscrow,
  stubMode,
  stubWallet,
  type EscrowStub,
} from "../test/stubs.tsx";
import { FundPage } from "./fund-page.tsx";
import type { Mode } from "./mode.ts";
import type { Wallet } from "./wallet.ts";

const PENDING_KEY = "bumptip:pending";
const PACKAGE_JSON = JSON.stringify({
  dependencies: { express: "^5.3.0", react: "^19.3.0", local: "workspace:*" },
});
const PENDING = { ...SIGNED, total: "7 XLM", packages: ["left-pad"] };
const CLAIM: StandingClaim = { sequence: 1, payout: BOB, releaseAt: LEDGER_TIME + 3600 };
const [XLM, USDC] = ["XLM", "USDC"].map((symbol) => TOKENS.find((token) => token.symbol === symbol)!);

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });
const type = (label: string, value: string) =>
  fireEvent.input(screen.getByLabelText(label), { target: { value } });

/** What each call to `fund` was asked to send. */
let sent: { payer: string; token: string; payments: Payment[] }[];

/** Opens the page. Every payment is noted in `sent` before `replaced.fund` answers. */
function openPage(
  replaced: Partial<EscrowStub> = {},
  { wallet = stubWallet(), ...mode }: Partial<Mode> & { wallet?: Wallet | null } = {},
) {
  const escrow = stubEscrow(replaced);
  const { fund } = escrow;
  escrow.fund = (signer, token, payments) => {
    sent.push({ payer: signer.address, token, payments });
    return fund(signer, token, payments);
  };
  return renderPage(<FundPage mode={stubMode(escrow, mode)} />, wallet);
}

async function listPackages(text = PACKAGE_JSON) {
  type("Your package.json", text);
  fireEvent.click(button("List packages"));
  await screen.findByRole("heading", { name: /to pay$/ });
}

async function openReview() {
  await listPackages();
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
}

/** Lets every answer that is ready reach the page. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

/** Another tab of the browser stores its payment, and this one is told. */
function payInAnotherTab() {
  localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
  dispatchEvent(new StorageEvent("storage", { key: PENDING_KEY }));
}

beforeEach(() => {
  sent = [];
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

test("a file becomes a split, a review, then a payment", async () => {
  openPage();
  await listPackages();
  assert.ok(screen.getByRole("heading", { name: "2 packages to pay" }));
  const [, express, react] = screen.getAllByRole("row");
  assert.match(express!.textContent!, /express.*5 XLM/);
  assert.match(react!.textContent!, /react.*5 XLM/);
  const skipped = screen.getByRole("region", { name: "1 skipped" });
  assert.match(skipped.textContent!, /localNot installed from npm/);

  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  assert.ok(screen.getByText(/^10 XLM, plus a network fee of at most 0\.01 XLM$/));
  assert.ok(screen.getByText(ALICE));
  assert.deepEqual(sent, []);

  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
  assert.deepEqual(sent, [
    {
      payer: ALICE,
      token: XLM!.contractId,
      payments: [
        { package: "express", amount: 5_0000000n },
        { package: "react", amount: 5_0000000n },
      ],
    },
  ]);
  await waitFor(() => assert.equal(localStorage.getItem(PENDING_KEY), null));
});

test("a package that npm does not have, or that is left out, gets nothing", async () => {
  openPage({}, { isPublic: async (name) => name !== "react" });
  await listPackages(JSON.stringify({ dependencies: { a: "1", b: "1", react: "1" } }));
  assert.match(screen.getByRole("region", { name: "1 skipped" }).textContent!, /reactNot public on npm/);
  fireEvent.click(screen.getByRole("checkbox", { name: "b" }));
  assert.ok(await screen.findByRole("heading", { name: "1 package to pay" }));
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for a");
  assert.deepEqual(sent[0]!.payments, [{ package: "a", amount: 10_0000000n }]);
});

test("the form says what stops a review", async () => {
  const { connect } = openPage({ tokenBalance: async () => 1n }, { wallet: null });
  type("Your package.json", "{");
  fireEvent.click(button("List packages"));
  assert.ok(await screen.findByRole("alert"));

  await listPackages();
  type("Total to share equally", "0");
  fireEvent.click(button("Review payment"));
  assert.equal((await screen.findByRole("alert")).textContent, "Enter an amount above zero.");

  type("Total to share equally", "10");
  fireEvent.click(button("Review payment"));
  assert.match((await screen.findByRole("alert")).textContent!, /Connect an account above first/);

  act(() => connect(stubWallet()));
  fireEvent.click(button("Review payment"));
  assert.match((await screen.findByRole("alert")).textContent!, /^This account has 0\.0000001 XLM\./);
});

// The review describes the form as it was: once the form changes, it must not open.
const CHANGES: Record<string, (page: ReturnType<typeof openPage>) => void> = {
  token: () => fireEvent.change(screen.getByLabelText("Token"), { target: { value: "USDC" } }),
  amount: () => type("Total to share equally", "20"),
  account: ({ connect }) => act(() => connect(stubWallet(BOB))),
  file: () => fireEvent.click(button("Change package.json")),
  selection: () => fireEvent.click(screen.getByRole("checkbox", { name: "react" })),
};
for (const [changed, change] of Object.entries(CHANGES)) {
  test(`a review that loads is dropped when the ${changed} changes`, async () => {
    const late = deferred<bigint>();
    const page = openPage({ fundFee: () => late.promise });
    await listPackages();
    fireEvent.click(button("Review payment"));
    await screen.findByRole("button", { name: "Looking for existing claims…" });
    await settle();

    change(page);
    await settle();
    late.resolve(1n);
    await settle();
    assert.ok(!screen.queryByRole("heading", { name: "Review your payment" }));
    assert.ok(!screen.queryByRole("button", { name: "Looking for existing claims…" }));
    assert.deepEqual(sent, []);
  });
}

test("a late review does not replace the one of the new form", async () => {
  const late = deferred<bigint>();
  const fees = [late.promise, Promise.resolve(100_000n)];
  openPage({ fundFee: () => fees.shift()! });
  await listPackages();
  fireEvent.click(button("Review payment"));
  await settle();
  fireEvent.change(screen.getByLabelText("Token"), { target: { value: "USDC" } });
  type("Total to share equally", "4");
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  late.resolve(1n);
  await settle();

  fireEvent.click(button("Pay 4 USDC"));
  await heading("4 USDC set aside for 2 packages");
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.token, USDC!.contractId);
  assert.deepEqual(sent[0]!.payments.map(({ amount }) => amount), [2_0000000n, 2_0000000n]);
});

test("a review closes when the account changes", async () => {
  const { connect } = openPage();
  await openReview();
  act(() => connect(stubWallet(BOB)));
  assert.ok(!screen.queryByRole("heading", { name: "Review your payment" }));
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
  assert.deepEqual(sent.map(({ payer }) => payer), [BOB]);
});

test("a refused signature sends nothing and can be asked again", async () => {
  let answers = 0;
  const wallet = stubWallet(ALICE, async (transaction) => {
    if (answers++ === 0) throw new UserError("The signature was declined in Varial.");
    return transaction;
  });
  openPage({}, { wallet });
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  assert.match((await screen.findByRole("alert")).textContent!, /The signature was declined in Varial/);
  assert.equal(localStorage.getItem(PENDING_KEY), null);

  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
});

test("a payment is stored before it is sent, and found again after a remount", async () => {
  const answer = deferred<Receipt<null>>();
  const outcome = deferred<"passed">();
  const replaced: Partial<EscrowStub> = {
    fund: async (signer) => {
      signer.beforeSend?.(SIGNED);
      const stored = JSON.parse(localStorage.getItem(PENDING_KEY)!);
      assert.deepEqual(stored, { ...SIGNED, total: "10 XLM", packages: ["express", "react"] });
      return answer.promise;
    },
    findOutcome: () => outcome.promise,
  };
  const page = openPage(replaced);
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  await screen.findByText(/^Sent to testnet/);
  page.unmount();

  openPage(replaced);
  await heading("Your last payment");
  assert.ok(screen.getByText("10 XLM for 2 packages."));
  assert.ok(screen.getByText("Sent, but not confirmed yet"));
  assert.ok(!screen.queryByRole("button", { name: /^Pay|payment$/ }));

  outcome.resolve("passed");
  await heading("10 XLM set aside for 2 packages");
  await waitFor(() => assert.equal(localStorage.getItem(PENDING_KEY), null));
  assert.equal(sent.length, 1);
  answer.resolve({ hash: HASH, value: null });
  await settle();
});

test("a send refused with 429 frees the way for another try", async () => {
  let tries = 0;
  openPage({
    fund: async (signer) => {
      signer.beforeSend?.(SIGNED);
      if (tries++ === 0) throw new ConnectionError("Testnet is busy (429). Nothing changed.");
      return { hash: HASH, value: null };
    },
  });
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  assert.match((await screen.findByRole("alert")).textContent!, /Testnet is busy \(429\)/);
  await waitFor(() => assert.equal(localStorage.getItem(PENDING_KEY), null));

  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
  assert.equal(tries, 2);
});

test("a claim that appears before \"Pay\" is shown first, and nothing is sent", async () => {
  let claim: StandingClaim | null = null;
  openPage({ getClaim: async (name) => (name === "react" ? claim : null) });
  await openReview();
  assert.ok(!screen.queryByText(/already claimed/));

  claim = CLAIM;
  fireEvent.click(button("Pay 10 XLM"));
  const alert = await screen.findByRole("alert");
  assert.match(alert.textContent!, /^Nothing was sent.* for react\./);
  const claimed = screen.getByRole("region", { name: "1 package is already claimed" });
  assert.ok(within(claimed).getByText(BOB));
  assert.deepEqual(sent, []);

  // Read again: the visitor accepts it.
  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
  assert.equal(sent.length, 1);
});

test("a claimed package can be left out of the review", async () => {
  openPage({ getClaim: async (name) => (name === "react" ? CLAIM : null) });
  await openReview();
  fireEvent.click(button("Leave out react"));
  assert.ok(await screen.findByRole("heading", { name: "1 package to pay" }));
  assert.equal((screen.getByRole("checkbox", { name: "react" }) as HTMLInputElement).checked, false);
});

test("claims that cannot be read again stop the payment", async () => {
  let fails = false;
  openPage({
    getClaim: async () => {
      if (fails) throw new UserError("The server gave no answer.");
      return null;
    },
  });
  await openReview();
  fails = true;
  fireEvent.click(button("Pay 10 XLM"));
  assert.match((await screen.findByRole("alert")).textContent!, /Nothing was sentThe server gave no answer/);
  assert.deepEqual(sent, []);
});

test("a second press on \"Pay\" sends nothing more", async () => {
  let getClaim = async (): Promise<StandingClaim | null> => null;
  openPage({ getClaim: () => getClaim() });
  await openReview();
  const reading = deferred<null>();
  getClaim = () => reading.promise;
  fireEvent.click(button("Pay 10 XLM"));
  fireEvent.click(await screen.findByRole("button", { name: "Checking the claims again…" }));
  await settle();
  assert.ok(!screen.queryByRole("alert"));
  reading.resolve(null);
  await heading("10 XLM set aside for 2 packages");
  assert.equal(sent.length, 1);
});

test("a payment from another tab replaces the review that is open here", async () => {
  openPage();
  await openReview();
  act(payInAnotherTab);
  await heading("Your last payment");
  assert.ok(screen.getByText("7 XLM for left-pad."));
  assert.deepEqual(sent, []);
});

test("a payment that another tab stored just before \"Pay\" stops this one", async () => {
  openPage();
  await openReview();
  // The browser has not told this tab yet.
  localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
  fireEvent.click(button("Pay 10 XLM"));
  await heading("Your last payment");
  assert.deepEqual(sent, []);
});

test("\"Pay\" sends nothing while another tab is paying", async () => {
  const other = deferred<void>();
  openPage();
  await openReview();
  const paying = navigator.locks.request("bumptip:pending", { ifAvailable: true }, () => other.promise);
  fireEvent.click(button("Pay 10 XLM"));
  assert.match((await screen.findByRole("alert")).textContent!, /Another tab of this browser is paying/);
  assert.deepEqual(sent, []);
  other.resolve();
  await paying;
});
