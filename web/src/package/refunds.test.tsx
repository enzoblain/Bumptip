import { visibleText } from "../../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, fireEvent, screen } from "@testing-library/preact";
import { XLM } from "bumptip/core/deployments.ts";
import type { LateOutcome } from "bumptip/core/transactions.ts";
import { UserError } from "bumptip/core/user-error.ts";
import { busyOnce } from "../../test/busy-once.ts";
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

test("a payment says when it can be taken back, and what can happen until then", async () => {
  const paid = LEDGER_TIME - 60;
  const from = paid + refundPeriod;
  const sentence = async (fundedAt: number, releaseAt?: number) => {
    const page = openPackagePage({
      getDeposit: paidAt(fundedAt),
      getClaim: async () => (releaseAt === undefined ? null : { sequence: 1, payout: BOB, releaseAt }),
    });
    const text = visibleText((await screen.findByText(/latest payment on/)).closest("p")!);
    page.unmount();
    return text;
  };
  const start = `5 XLM, latest payment on <${paid}>.`;
  const locked = `${start} You can take it back from <${from}>, or earlier if a new claim starts a delay.`;
  assert.equal(await sentence(paid), locked);
  assert.equal(await sentence(paid, paid - 60), `${locked} Until then, anyone can send it to the claimed address.`);
  assert.equal(
    await sentence(paid, LEDGER_TIME + 3600),
    `${start} You can take it back until <${LEDGER_TIME + 3600}>, while the claim's delay runs.`,
  );
  assert.equal(
    await sentence(1),
    "5 XLM, latest payment on <1>. You can take it back: nobody collected it in time.",
  );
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
  assert.ok(screen.getByText(/You asked to take it back/));
  assert.ok(!screen.queryByText(/You can take it back/));
  assert.ok(!screen.queryByRole("button", TAKE_BACK));
  assert.ok(!screen.queryByRole("alert"));
  assert.ok(!screen.queryByText("The money is back in your account"));

  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await screen.findByText("The money is back in your account");
  assert.deepEqual(asked, Array(2).fill([HASH, SIGNED.validUntil]));
  // The page read the contract again.
  await screen.findByText(/has nothing waiting for this package/);
});

test("a refund that passed while the page was reloaded says so, and is not offered again", async () => {
  let waiting = true;
  const answer = deferred<{ hash: string; value: bigint }>();
  const replaced: Partial<EscrowStub> = {
    getDeposit: (...args) => (waiting ? paidAt(1)(...args) : Promise.resolve(null)),
    refund: (signer) => {
      signer.beforeSend?.(SIGNED);
      return answer.promise;
    },
    findOutcome: async () => "passed",
  };
  const page = openPackagePage(replaced);
  fireEvent.click(await screen.findByRole("button", TAKE_BACK));
  await screen.findByText(/^Sent to testnet/);
  page.unmount();
  waiting = false;

  openPackagePage(replaced);
  await screen.findByText("The money is back in your account");
  await screen.findByText(/has nothing waiting for this package/);
  assert.ok(!screen.queryByRole("button", TAKE_BACK));
  answer.resolve({ hash: HASH, value: AMOUNT });
});

for (const next of [stubWallet(BOB), null]) {
  test(`a refund approved after the account was ${next ? "changed" : "disconnected"} is shown and followed`, async () => {
    const signature = deferred<void>();
    let outcome: LateOutcome = "unknown";
    const { connect } = openPackagePage({
      getDeposit: async (payer, ...args) => (payer === ALICE ? paidAt(1)(payer, ...args) : null),
      refund: async (signer) => {
        await signature.promise;
        signer.beforeSend?.(SIGNED);
        throw LOST;
      },
      findOutcome: async () => outcome,
    });
    fireEvent.click(await screen.findByRole("button", TAKE_BACK));
    await screen.findByText(/Approve it in Varial/);
    act(() => connect(next));
    await screen.findByText(next ? /GAAA…AWHF has nothing waiting/ : /Connect the account you paid with/);
    signature.resolve();
    await screen.findByText("Sent, but not confirmed yet");
    assert.ok(screen.getByText("5 XLM, back to the account GDDY…JTPR."));

    outcome = "passed";
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText(/^The money is back in/);
  });
}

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

test("the result says what the contract gave back, even when more was paid since", async () => {
  openPackagePage({ getDeposit: paidAt(1), refund: async () => ({ hash: HASH, value: 6_0000000n }) });
  fireEvent.click(await screen.findByRole("button", TAKE_BACK));
  await screen.findByText("6 XLM, back to the account GDDY…JTPR.");
});

test("payments are read again when a server is busy for a moment", async () => {
  openPackagePage({ getDeposit: busyOnce(paidAt(1)) });
  await screen.findByRole("button", TAKE_BACK, SOON);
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
