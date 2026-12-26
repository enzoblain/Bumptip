import "../../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { act, cleanup, fireEvent, screen, waitForElementToBeRemoved, within } from "@testing-library/preact";
import { XLM } from "../../../cli/src/core/deployments.ts";
import type { LateOutcome } from "../../../cli/src/core/transactions.ts";
import { UserError } from "../../../cli/src/core/user-error.ts";
import { AMOUNT, LOST, openPackagePage, paidAt, SOON } from "../../test/package-page.tsx";
import {
  ALICE,
  BOB,
  deferred,
  HASH,
  LEDGER_TIME,
  SIGNED,
  stubEscrow,
  stubMode,
  stubWallet,
  USDC,
  type EscrowStub,
} from "../../test/stubs.tsx";

const { refundPeriod } = stubMode(stubEscrow()).deployment;
const TAKE_BACK = { name: "Take back 5 XLM" };

afterEach(cleanup);

test("a payment nobody collected is taken back, once", async () => {
  const asked: unknown[] = [];
  let waiting = true;
  openPackagePage({
    getDeposit: (...args) => (waiting ? paidAt(1)(...args) : Promise.resolve(null)),
    refund: async (signer, name, token) => {
      asked.push([signer.address, name, token]);
      signer.beforeSend?.(SIGNED);
      waiting = false;
      return { hash: HASH, value: AMOUNT };
    },
  });
  const refund = await screen.findByRole("button", TAKE_BACK);
  // Nothing is awaited: the page has not rendered again between them.
  fireEvent.click(refund);
  fireEvent.click(refund);
  await screen.findByText("The money is back in your account");
  assert.deepEqual(asked, [[ALICE, "express", XLM.contractId]]);
  await screen.findByText(/has nothing waiting for this package/);
  assert.ok(!screen.queryByRole("button", TAKE_BACK));
});

test("the refund button appears by itself when its date passes", async () => {
  const page = openPackagePage({ getDeposit: paidAt(LEDGER_TIME + 2 - refundPeriod) });
  await screen.findByText(/You can take it back from/);
  assert.ok(!screen.queryByRole("button", TAKE_BACK));
  await screen.findByRole("button", TAKE_BACK, SOON);
  assert.ok(page.age() >= 2000, `the button appeared after ${Math.round(page.age())} ms`);
});

test("a payment can be taken back while the delay of a claim runs", async () => {
  openPackagePage({
    getClaim: async () => ({ sequence: 1, payout: BOB, releaseAt: LEDGER_TIME + 3600 }),
    getDeposit: paidAt(LEDGER_TIME - 60),
  });
  await screen.findByRole("button", TAKE_BACK);
  assert.ok(screen.getByText(/You can take it back until/));
});

test("a refund that was declined says so and can be asked again", async () => {
  let tries = 0;
  const refund: EscrowStub["refund"] = async () => {
    if (tries++ === 0) throw new UserError("The signature was declined in Varial.");
    return { hash: HASH, value: AMOUNT };
  };
  openPackagePage({ getDeposit: paidAt(1), refund });
  fireEvent.click(await screen.findByRole("button", TAKE_BACK));
  assert.match((await screen.findByRole("alert")).textContent!, /The signature was declined in Varial/);
  fireEvent.click(screen.getByRole("button", TAKE_BACK));
  await screen.findByText("The money is back in your account");
  assert.ok(!screen.queryByRole("alert"));
});

test("a refund whose answer was lost is followed to its result, not called a failure", async () => {
  const outcomes: LateOutcome[] = ["unknown", "passed"];
  const asked: unknown[] = [];
  openPackagePage({
    getDeposit: (...args) => (outcomes.length > 0 ? paidAt(1)(...args) : Promise.resolve(null)),
    refund: async () => {
      throw LOST;
    },
    findOutcome: async (...args) => {
      asked.push(args);
      return outcomes.shift()!;
    },
  });
  fireEvent.click(await screen.findByRole("button", TAKE_BACK));
  await screen.findByText("Sent, but not confirmed yet");
  assert.ok(screen.getByText(HASH));
  assert.ok(!screen.queryByRole("alert"));
  assert.ok(!screen.queryByText("The money is back in your account"));

  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await screen.findByText("The money is back in your account");
  assert.deepEqual(asked, Array(2).fill([HASH, SIGNED.validUntil]));
  // The page read the contract again.
  await screen.findByText(/has nothing waiting for this package/);
});

test("a refund that passed while the page was reloaded is not offered again", async () => {
  let waiting = true;
  const answer = deferred<{ hash: string; value: bigint }>();
  const replaced: Partial<EscrowStub> = {
    getDeposit: (...args) => (waiting ? paidAt(1)(...args) : Promise.resolve(null)),
    refund: (signer) => {
      signer.beforeSend?.(SIGNED);
      return answer.promise;
    },
  };
  const page = openPackagePage(replaced);
  fireEvent.click(await screen.findByRole("button", TAKE_BACK));
  await screen.findByText(/^Sent to testnet/);
  page.unmount();
  waiting = false;

  openPackagePage(replaced);
  await screen.findByText(/has nothing waiting for this package/);
  assert.ok(!screen.queryByRole("button", TAKE_BACK));
  answer.resolve({ hash: HASH, value: AMOUNT });
});

test("payments are those of the connected account", async () => {
  const { connect } = openPackagePage(
    { getDeposit: async (payer, ...args) => (payer === ALICE ? paidAt(1)(payer, ...args) : null) },
    { wallet: null },
  );
  await screen.findByText(/Connect the account you paid with/);
  assert.ok(!screen.queryByRole("button", { name: "Create a throwaway account" }));
  act(() => connect(stubWallet(ALICE)));
  await screen.findByRole("button", TAKE_BACK);
  act(() => connect(stubWallet(BOB)));
  await screen.findByText(/The account GAAA…AWHF has nothing waiting/);
  assert.ok(!screen.queryByRole("button", TAKE_BACK));
});

test("payments that cannot be read are not shown as none, and can be read again", async () => {
  let fails = true;
  openPackagePage({
    getDeposit: async (...args) => {
      if (fails) throw new UserError("The server gave no answer.");
      return paidAt(1)(...args);
    },
  });
  const alert = await screen.findByRole("alert");
  assert.match(alert.textContent!, /Your payments could not be read.*The server gave no answer/);
  assert.ok(!screen.queryByText(/has nothing waiting/));
  fails = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("button", TAKE_BACK);
});

test("each payment is taken back in its own token", async () => {
  const asked: string[] = [];
  openPackagePage({
    getDeposit: async (_payer, _name, token) => ({
      amount: token === USDC.contractId ? 2_0000000n : AMOUNT,
      fundedAt: 1,
    }),
    refund: async (_signer, _name, token) => {
      asked.push(token);
      return { hash: HASH, value: 1n };
    },
  });
  await screen.findByRole("button", TAKE_BACK);
  fireEvent.click(screen.getByRole("button", { name: "Take back 2 USDC" }));
  await screen.findByText("The money is back in your account");
  assert.deepEqual(asked, [USDC.contractId]);
});

test("the button says that a refund is under way, from the signature to the answer", async () => {
  const signature = deferred<void>();
  const answer = deferred<{ hash: string; value: bigint }>();
  openPackagePage({
    getDeposit: paidAt(1),
    refund: async (signer) => {
      await signature.promise;
      signer.beforeSend?.(SIGNED);
      return answer.promise;
    },
  });
  const isBusy = () => screen.getByRole("button", TAKE_BACK).getAttribute("aria-busy");
  fireEvent.click(await screen.findByRole("button", TAKE_BACK));
  await screen.findByText(/Approve it in Varial/);
  assert.equal(isBusy(), "true");
  signature.resolve();
  await screen.findByText(/^Sent to testnet/);
  assert.equal(isBusy(), "true");
  answer.resolve({ hash: HASH, value: AMOUNT });
  await screen.findByText("The money is back in your account");
  assert.equal(isBusy(), "false");
});

// Only payments are remembered between tabs: the contract is what stops a second refund.
test("a second tab still offers a refund that passed in the first, and shows that the contract refuses it", async () => {
  let waiting = true;
  let refunds = 0;
  const replaced: Partial<EscrowStub> = {
    getDeposit: (...args) => (waiting ? paidAt(1)(...args) : Promise.resolve(null)),
    refund: async () => {
      if (!waiting) throw new UserError("This account has nothing waiting for this package.");
      waiting = false;
      refunds++;
      return { hash: HASH, value: AMOUNT };
    },
  };
  const [first, second] = [openPackagePage(replaced), openPackagePage(replaced)].map(({ container }) =>
    within(container as HTMLElement),
  );
  const stale = await second!.findByRole("button", TAKE_BACK);
  fireEvent.click(await first!.findByRole("button", TAKE_BACK));
  await first!.findByText("The money is back in your account");

  fireEvent.click(stale);
  assert.match((await second!.findByRole("alert")).textContent!, /has nothing waiting/);
  assert.ok(!second!.queryByText("The money is back in your account"));
  assert.equal(refunds, 1);
  fireEvent.click(second!.getByRole("button", { name: "Refresh" }));
  await waitForElementToBeRemoved(() => second!.queryByRole("button", TAKE_BACK));
});
