import "../../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, fireEvent, render, screen } from "@testing-library/preact";
import type { StandingClaim } from "../../../cli/src/core/contract-values.ts";
import { ConnectionError, UserError } from "../../../cli/src/core/user-error.ts";
import {
  button,
  CLAIM,
  heading,
  listPackages,
  openFundPage,
  openReview,
  PENDING,
  PENDING_KEY,
  sent,
  type,
} from "../../test/fund-page.tsx";
import {
  BOB,
  deferred,
  LEDGER_TIME,
  settle,
  SIGNED,
  stubWallet,
  USDC,
} from "../../test/stubs.tsx";
import { Time } from "../components/time.tsx";

// The review describes the form as it was: once the form changes, it must not open.
const CHANGES: Record<string, (page: ReturnType<typeof openFundPage>) => void> = {
  token: () => fireEvent.change(screen.getByLabelText("Token"), { target: { value: "USDC" } }),
  amount: () => type("Total to share equally", "20"),
  account: ({ connect }) => act(() => connect(stubWallet(BOB))),
  file: () => fireEvent.click(button("Change package.json")),
  selection: () => fireEvent.click(screen.getByRole("checkbox", { name: "react" })),
};
for (const [changed, change] of Object.entries(CHANGES)) {
  test(`a review that loads is dropped when the ${changed} changes`, async () => {
    const late = deferred<bigint>();
    const page = openFundPage({ fundFee: () => late.promise });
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
  openFundPage({ fundFee: () => fees.shift()! });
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
  assert.equal(sent[0]!.token, USDC.contractId);
  assert.deepEqual(sent[0]!.payments.map(({ amount }) => amount), [2_0000000n, 2_0000000n]);
});

test("a review closes when the account changes", async () => {
  const { connect } = openFundPage();
  await openReview();
  act(() => connect(stubWallet(BOB)));
  assert.ok(!screen.queryByRole("heading", { name: "Review your payment" }));
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
  assert.deepEqual(sent.map(({ payer }) => payer), [BOB]);
});

test("a claimed package can be left out of the review", async () => {
  openFundPage({ getClaim: async (name) => (name === "react" ? CLAIM : null) });
  await openReview();
  fireEvent.click(button("Leave out react"));
  assert.ok(await screen.findByRole("heading", { name: "1 package to pay" }));
  assert.equal((screen.getByRole("checkbox", { name: "react" }) as HTMLInputElement).checked, false);
});

test("leaving out a package after a failed send leads back to the form", async () => {
  openFundPage({
    getClaim: async (name) => (name === "react" ? CLAIM : null),
    fund: async (signer) => {
      signer.beforeSend?.(SIGNED);
      throw new ConnectionError("Testnet is busy (429). Nothing changed.");
    },
  });
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  await screen.findByText(/Testnet is busy/);
  fireEvent.click(button("Leave out react"));
  assert.ok(await screen.findByRole("heading", { name: "1 package to pay" }));
  assert.ok(button("Review payment"));
});

test("\"Review payment\" pressed twice reads once", async () => {
  const fee = deferred<bigint>();
  let readings = 0;
  openFundPage({
    fundFee: () => {
      readings++;
      return fee.promise;
    },
  });
  await listPackages();
  fireEvent.click(button("Review payment"));
  fireEvent.click(await screen.findByRole("button", { name: "Looking for existing claims…" }));
  await settle();
  fee.resolve(100_000n);
  await heading("Review your payment");
  assert.equal(readings, 1);
});

test("\"Review payment\" shows a payment that another tab just stored", async () => {
  openFundPage();
  await listPackages();
  // The browser has not told this tab yet.
  localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
  fireEvent.click(button("Review payment"));
  await heading("Your last payment");
});

test("a late error about a form that has changed is not shown", async () => {
  const fee = deferred<bigint>();
  openFundPage({ fundFee: () => fee.promise });
  await listPackages();
  fireEvent.click(button("Review payment"));
  await settle();
  type("Total to share equally", "20");
  fee.reject(new UserError("The server gave no answer."));
  await settle();
  assert.ok(!screen.queryByRole("alert"));
});

test("a new review does not repeat why an earlier press sent nothing", async () => {
  let fails = false;
  openFundPage({
    getClaim: async () => {
      if (fails) throw new UserError("The server gave no answer.");
      return null;
    },
  });
  await openReview();
  fails = true;
  fireEvent.click(button("Pay 10 XLM"));
  await screen.findByRole("alert");
  await settle();
  fails = false;
  fireEvent.click(button("Edit payment"));
  fireEvent.click(await screen.findByRole("button", { name: "Review payment" }));
  await heading("Review your payment");
  assert.ok(!screen.queryByText("Nothing was sent"));
});

test("a check that the change of account stopped says nothing on the next review", async () => {
  const reading = deferred<null>();
  let getClaim = async (): Promise<StandingClaim | null> => null;
  const { connect } = openFundPage({ getClaim: () => getClaim() });
  await openReview();
  getClaim = () => reading.promise;
  fireEvent.click(button("Pay 10 XLM"));
  await screen.findByRole("button", { name: "Checking the claims again…" });
  act(() => connect(stubWallet(BOB)));
  getClaim = async () => null;
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  assert.ok(button("Pay 10 XLM"));

  reading.reject(new UserError("The server gave no answer."));
  await settle();
  assert.ok(!screen.queryByRole("alert"));
  assert.deepEqual(sent, []);
});

test("a review is read from its top, and again when its claims change", async (t) => {
  const scroll = t.mock.method(globalThis, "scrollTo", () => {});
  let claim: StandingClaim | null = null;
  openFundPage({ getClaim: async () => claim });
  await listPackages();
  assert.equal(scroll.mock.callCount(), 0);
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  claim = CLAIM;
  fireEvent.click(button("Pay 10 XLM"));
  await screen.findByRole("alert");
  assert.deepEqual(scroll.mock.calls.map((call) => call.arguments), [[0, 0], [0, 0]]);
});

test("a review asked for as soon as the account appears is not dropped", async () => {
  const { connect } = openFundPage({}, { wallet: null });
  await listPackages();
  // Neither `act` nor `findBy`: they would let the page finish what it leaves for after a paint.
  connect(stubWallet(BOB));
  for (let step = 0; step < 100 && !screen.queryByText(BOB); step++) await Promise.resolve();
  assert.ok(screen.getByText(BOB));
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
});

/** A moment as the page words it, which depends on the time zone of this computer. */
const written = (seconds: number) => render(<Time seconds={seconds} />).container.textContent;

/** What the review says about the date of the claim on react, and the delay after it. */
async function readDelay(releaseAt: number) {
  openFundPage({ getClaim: async (name) => (name === "react" ? { ...CLAIM, releaseAt } : null) });
  await openReview();
  return screen.getByText(/^Claimed on/).textContent;
}

// The delay of the stubbed contract is one day. LEDGER_TIME is years ahead of this
// computer's clock, so a moment just before it has passed for the network only.
test("a claim whose delay is running leaves the payer time to take the money back", async () => {
  const releaseAt = LEDGER_TIME + 3600;
  assert.equal(
    await readDelay(releaseAt),
    `Claimed on ${written(releaseAt - 86_400)}. You can take your money back until ${written(releaseAt)}. After that, anyone can send it to this address.`,
  );
});

test("a claim whose delay is over says that the money can leave at once", async () => {
  const releaseAt = LEDGER_TIME - 3600;
  assert.equal(
    await readDelay(releaseAt),
    `Claimed on ${written(releaseAt - 86_400)}. Its public delay is over: your money can be sent there at once, and you may have no time to take it back.`,
  );
});

test("a review where every package is claimed promises no refund for lack of a claim", async () => {
  openFundPage({ getClaim: async () => CLAIM });
  await openReview();
  assert.ok(screen.getByRole("heading", { name: "2 packages are already claimed" }));
  assert.ok(!screen.queryByText("If nobody claims"));
});

test("a review with a package left unclaimed says when its money can be taken back", async () => {
  openFundPage({ getClaim: async (name) => (name === "react" ? CLAIM : null) });
  await openReview();
  assert.equal(
    screen.getByText("If nobody claims").nextElementSibling!.textContent,
    "You can take the money back 180 days after your latest payment to the package",
  );
});
