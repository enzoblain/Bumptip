import "../../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/preact";
import type { StandingClaim } from "../../../cli/src/core/contract-values.ts";
import type { LateOutcome, Receipt } from "../../../cli/src/core/transactions.ts";
import { ConnectionError, UnconfirmedError, UserError } from "../../../cli/src/core/user-error.ts";
import {
  button,
  CLAIM,
  heading,
  openFundPage,
  openReview,
  PENDING,
  PENDING_KEY,
  sent,
} from "../../test/fund-page.tsx";
import {
  ALICE,
  BOB,
  deferred,
  type EscrowStub,
  HASH,
  settle,
  SIGNED,
  stubWallet,
} from "../../test/stubs.tsx";

/** Another tab of the browser stores its payment, and this one is told. */
function payInAnotherTab() {
  localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
  dispatchEvent(new StorageEvent("storage", { key: PENDING_KEY }));
}

test("a refused signature sends nothing and can be asked again", async () => {
  let answers = 0;
  const wallet = stubWallet(ALICE, async (transaction) => {
    if (answers++ === 0) throw new UserError("The signature was declined in Varial.");
    return transaction;
  });
  openFundPage({}, { wallet });
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  assert.match((await screen.findByRole("alert")).textContent!, /The signature was declined in Varial/);
  await settle();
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
  const page = openFundPage(replaced);
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  await screen.findByText(/^Sent to testnet/);
  page.unmount();

  openFundPage(replaced);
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
  openFundPage({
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
  openFundPage({ getClaim: async (name) => (name === "react" ? claim : null) });
  await openReview();
  assert.ok(!screen.queryByText(/already claimed/));

  claim = CLAIM;
  fireEvent.click(button("Pay 10 XLM"));
  const alert = await screen.findByRole("alert");
  assert.match(alert.textContent!, /^Nothing was sent.* for react\./);
  const claimed = screen.getByRole("region", { name: "1 package is already claimed" });
  assert.ok(within(claimed).getByText(BOB));
  assert.deepEqual(sent, []);

  // Read again: the visitor accepts it, once the first press is over.
  await settle();
  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
  assert.equal(sent.length, 1);
});

test("claims that cannot be read again stop the payment", async () => {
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
  assert.match((await screen.findByRole("alert")).textContent!, /Nothing was sentThe server gave no answer/);
  assert.deepEqual(sent, []);
});

test("a second press on \"Pay\" sends nothing more", async () => {
  let getClaim = async (): Promise<StandingClaim | null> => null;
  openFundPage({ getClaim: () => getClaim() });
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

test("two presses on \"Pay\" at once send one payment, without a false alarm", async () => {
  const reading = deferred<null>();
  let getClaim = async (): Promise<StandingClaim | null> => null;
  openFundPage({ getClaim: () => getClaim() });
  await openReview();
  getClaim = () => reading.promise;
  // Nothing is awaited: the page has not rendered again between them.
  const pay = button("Pay 10 XLM");
  fireEvent.click(pay);
  fireEvent.click(pay);
  await settle();
  assert.ok(!screen.queryByRole("alert"));
  reading.resolve(null);
  await heading("10 XLM set aside for 2 packages");
  assert.equal(sent.length, 1);
});

test("presses on \"Pay\" while the account signs ask for one signature", async () => {
  const signature = deferred<string>();
  let asked = 0;
  const wallet = stubWallet(ALICE, () => {
    asked++;
    return signature.promise;
  });
  openFundPage({}, { wallet });
  await openReview();
  const pay = button("Pay 10 XLM");
  fireEvent.click(pay);
  fireEvent.click(pay);
  await screen.findByText(/Approve it in Varial/);
  assert.equal(localStorage.getItem(PENDING_KEY), null, "only the guard stops the next press");
  fireEvent.click(button("Paying…"));
  await settle();
  assert.equal(asked, 1);
  assert.ok(!screen.queryByRole("alert"));
  signature.resolve("signed");
  await heading("10 XLM set aside for 2 packages");
  assert.equal(asked, 1);
  assert.equal(sent.length, 1);
});

test("without the browser's locks, a payment to sign still stops one from another account", async (t) => {
  t.mock.method(navigator.locks, "request", () => Promise.reject(new Error("SecurityError")));
  const signature = deferred<string>();
  const asked: string[] = [];
  const signer = (address: string) =>
    stubWallet(address, () => {
      asked.push(address);
      return signature.promise;
    });
  const { connect } = openFundPage({}, { wallet: signer(ALICE) });
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  await screen.findByText(/Approve it in Varial/);

  act(() => connect(signer(BOB)));
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  fireEvent.click(button("Pay 10 XLM"));
  await settle();
  assert.deepEqual(asked, [ALICE]);
  signature.resolve("signed");
  await heading("10 XLM set aside for 2 packages");
  assert.deepEqual(sent.map(({ payer }) => payer), [ALICE]);
});

test("the review stays while its own payment is sent", async () => {
  const answer = deferred<Receipt<null>>();
  openFundPage({
    fund: (signer) => {
      signer.beforeSend?.(SIGNED);
      return answer.promise;
    },
  });
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  await screen.findByText(/^Sent to testnet/);
  await settle();
  assert.ok(screen.getByRole("heading", { name: "Review your payment" }));
  assert.ok(button<HTMLButtonElement>("Edit payment").disabled);
  answer.resolve({ hash: HASH, value: null });
  await heading("10 XLM set aside for 2 packages");
});

test("a payment stops if the account changes while the claims are read again", async () => {
  const reading = deferred<null>();
  let getClaim = async (): Promise<StandingClaim | null> => null;
  const { connect } = openFundPage({ getClaim: () => getClaim() });
  await openReview();
  getClaim = () => reading.promise;
  fireEvent.click(button("Pay 10 XLM"));
  await screen.findByRole("button", { name: "Checking the claims again…" });
  act(() => connect(stubWallet(BOB)));
  reading.resolve(null);
  await settle();
  assert.ok(button("Review payment"));
  assert.deepEqual(sent, []);
});

test("a payment from another tab replaces the review that is open here", async () => {
  openFundPage();
  await openReview();
  act(payInAnotherTab);
  await heading("Your last payment");
  assert.ok(screen.getByText("7 XLM for left-pad."));
  assert.deepEqual(sent, []);
});

test("a payment that another tab stored just before \"Pay\" stops this one", async () => {
  openFundPage();
  await openReview();
  // The browser has not told this tab yet.
  localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
  fireEvent.click(button("Pay 10 XLM"));
  await heading("Your last payment");
  assert.deepEqual(sent, []);
});

test("\"Pay\" sends nothing while another tab is paying", async () => {
  const other = deferred<void>();
  openFundPage();
  await openReview();
  const paying = navigator.locks.request("bumptip:pending", { ifAvailable: true }, () => other.promise);
  fireEvent.click(button("Pay 10 XLM"));
  assert.match((await screen.findByRole("alert")).textContent!, /Another tab of this browser is paying/);
  assert.deepEqual(sent, []);
  other.resolve();
  await paying;
});

test("the payment that another tab just sent is shown, rather than a refusal", async () => {
  const other = deferred<void>();
  openFundPage();
  await openReview();
  const paying = navigator.locks.request(PENDING_KEY, { ifAvailable: true }, () => other.promise);
  // The browser has not told this tab yet.
  localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
  fireEvent.click(button("Pay 10 XLM"));
  await heading("Your last payment");
  assert.ok(!screen.queryByText(/Another tab of this browser is paying/));
  assert.deepEqual(sent, []);
  other.resolve();
  await paying;
});

test("a payment whose answer was lost is not offered again while it may have passed", async () => {
  const outcomes: LateOutcome[] = ["unknown", "passed"];
  openFundPage({
    getClaim: async (name) => (name === "react" ? CLAIM : null),
    fund: async (signer) => {
      signer.beforeSend?.(SIGNED);
      throw new UnconfirmedError("The connection dropped.", HASH, SIGNED.validUntil);
    },
    findOutcome: async () => outcomes.shift()!,
  });
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  await screen.findByText("Sent, but not confirmed yet");
  await settle();
  assert.ok(!screen.queryByRole("button", { name: /^Pay|^Edit payment$/ }));
  assert.ok(button<HTMLButtonElement>("Leave out react").disabled);
  assert.equal(JSON.parse(localStorage.getItem(PENDING_KEY)!).hash, HASH);

  fireEvent.click(button("Check again"));
  await heading("10 XLM set aside for 2 packages");
  assert.equal(sent.length, 1);
});

const ENDINGS: Partial<Record<LateOutcome, RegExp>> = {
  failed: /did not pass: no money moved/,
  expired: /did not pass: no money moved/,
  forgotten: /Look at it before you pay again/,
};
for (const [outcome, message] of Object.entries(ENDINGS)) {
  test(`after a reload, a payment found ${outcome} is explained before another is prepared`, async () => {
    localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
    openFundPage({ findOutcome: async () => outcome as LateOutcome });
    await heading("Your last payment");
    await screen.findByText(message);
    assert.ok(screen.getByText("7 XLM for left-pad."));
    fireEvent.click(button("Prepare a payment"));
    await heading(/^Pay the npm packages/);
    assert.equal(localStorage.getItem(PENDING_KEY), null);
  });
}

for (const from of ["here", "another tab"]) {
  test(`a late answer about an old payment changes nothing for the next one, sent from ${from}`, async () => {
    const next = "cd".repeat(32);
    const hashes = [HASH, next];
    const late = deferred<LateOutcome>();
    const answers: (LateOutcome | Promise<LateOutcome>)[] = [late.promise, "expired"];
    openFundPage({
      fund: async (signer) => {
        const hash = hashes.shift()!;
        signer.beforeSend?.({ ...SIGNED, hash });
        throw new UnconfirmedError("The connection dropped.", hash, SIGNED.validUntil);
      },
      findOutcome: async (hash) => (hash === HASH ? answers.shift()! : "unknown"),
    });
    await openReview();
    fireEvent.click(button("Pay 10 XLM"));
    fireEvent.click(await screen.findByRole("button", { name: "Check again" }));
    await screen.findByText(/did not pass: no money moved/);
    await waitFor(() => assert.equal(localStorage.getItem(PENDING_KEY), null));
    if (from === "here") fireEvent.click(button("Pay 10 XLM"));
    else {
      act(() => {
        localStorage.setItem(PENDING_KEY, JSON.stringify({ ...PENDING, hash: next }));
        dispatchEvent(new StorageEvent("storage", { key: PENDING_KEY }));
      });
    }
    await screen.findByText(next);
    await settle();

    late.resolve("expired");
    await settle();
    assert.ok(screen.getByText("Sent, but not confirmed yet"));
    assert.ok(!screen.queryByRole("button", { name: /^Pay/ }));
    assert.equal(JSON.parse(localStorage.getItem(PENDING_KEY)!).hash, next);
    assert.equal(sent.length, from === "here" ? 2 : 1);
  });
}

for (const [outcome, result] of Object.entries({
  expired: /did not pass: no money moved/,
  passed: /^The payment is confirmed on testnet/,
})) {
  test(`a payment found ${outcome} does not erase the newer one that another tab stored`, async () => {
    const answer = deferred<LateOutcome>();
    localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
    openFundPage({ findOutcome: () => answer.promise });
    await heading("Your last payment");
    // The browser has not told this tab yet.
    const newer = JSON.stringify({ ...PENDING, hash: "cd".repeat(32) });
    localStorage.setItem(PENDING_KEY, newer);
    answer.resolve(outcome as LateOutcome);
    await screen.findByText(result);
    // The page forgets a payment after a paint.
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(localStorage.getItem(PENDING_KEY), newer);
  });
}

test("the page asks again by itself about a payment whose result is not known", async (t) => {
  // The page of the previous test stops its timer after a paint, and must reach the real one.
  await new Promise((resolve) => setTimeout(resolve, 100));
  t.mock.timers.enable({ apis: ["setInterval"] });
  localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
  const outcomes: LateOutcome[] = ["unknown", "unknown", "passed"];
  openFundPage({ findOutcome: async () => outcomes.shift()! });
  await settle();
  for (const left of [1, 0]) {
    assert.ok(screen.getByText("Sent, but not confirmed yet"));
    t.mock.timers.tick(5000);
    await settle();
    assert.equal(outcomes.length, left);
  }
  assert.ok(screen.getByRole("heading", { name: "7 XLM set aside for left-pad" }));
});

test("a payment from another tab does not replace a result that is being read", async () => {
  openFundPage();
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
  act(payInAnotherTab);
  await settle();
  assert.ok(screen.getByRole("heading", { name: "10 XLM set aside for 2 packages" }));
});

test("a payment of test data is not shown among real ones, nor the reverse", async () => {
  localStorage.setItem("bumptip:test-pending", JSON.stringify(PENDING));
  openFundPage();
  await heading(/^Pay the npm packages/);
  cleanup();
  openFundPage({}, { testData: true });
  await heading("Your last payment");
  cleanup();
  localStorage.clear();
  localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
  openFundPage({}, { testData: true });
  await heading(/^Pay the npm packages/);
});
