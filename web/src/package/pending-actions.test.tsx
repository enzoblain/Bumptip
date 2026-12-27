import "../../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, fireEvent, screen, waitFor } from "@testing-library/preact";
import { XLM } from "bumptip/core/deployments.ts";
import type { LateOutcome, Receipt } from "bumptip/core/transactions.ts";
import { UnconfirmedError } from "bumptip/core/user-error.ts";
import { AMOUNT, LOST, openPackagePage, paidAt, RIPE_CLAIM } from "../../test/package-page.tsx";
import {
  ALICE,
  BOB,
  deferred,
  HASH,
  settle,
  SIGNED,
  stubEscrow,
  stubWallet,
  USDC,
  type EscrowStub,
} from "../../test/stubs.tsx";

const PENDING = JSON.stringify({ ...SIGNED, total: "5 XLM", packages: ["express"] });
const NOT_CONFIRMED = "Sent, but not confirmed yet";

/** What a refund and a release have in common: once sent, neither is offered until its result is known. */
const ACTIONS = {
  refund: {
    key: `bumptip:pending:refund:express:${XLM.contractId}:${ALICE}`,
    section: "Your payments",
    button: "Take back 5 XLM",
    otherToken: "Take back 2 USDC",
    done: "The money is back in your account",
    doneForOther: "The money is back in the account",
    about: `5 XLM, back to the account GDDY…JTPR.`,
    state: {
      getDeposit: async (_payer, _name, token) => ({
        amount: token === USDC.contractId ? 2_0000000n : AMOUNT,
        fundedAt: 1,
      }),
    } satisfies Partial<EscrowStub>,
  },
  release: {
    key: `bumptip:pending:release:express:${XLM.contractId}`,
    section: "Send the money to the claimed address",
    button: "Send 5 XLM",
    otherToken: "Send 2 USDC",
    done: "The money was sent to the claimed address",
    doneForOther: "The money was sent to the claimed address",
    about: "5 XLM for the claimed address.",
    state: {
      getClaim: async () => RIPE_CLAIM,
      balance: async (_name, token) => (token === USDC.contractId ? 2_0000000n : AMOUNT),
    } satisfies Partial<EscrowStub>,
  },
};
const offered = (name: string) => screen.queryByRole("button", { name });

/** Lets the page do what it leaves for after a paint. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 100));

/** Makes the browser refuse its storage, as it does when cookies are blocked. Returns how to stop. */
function blockStorage() {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get: () => {
      throw new Error("The operation is insecure.");
    },
  });
  return () => Object.defineProperty(globalThis, "localStorage", storage);
}

for (const [action, { key, section, button, otherToken, done, doneForOther, about, state }] of Object.entries(ACTIONS)) {
  /** Sends, and loses the answer. */
  const loseAnswer: Partial<EscrowStub> = {
    ...state,
    [action]: async (signer: Parameters<EscrowStub["refund"]>[0]): Promise<Receipt<bigint>> => {
      signer.beforeSend?.(SIGNED);
      throw LOST;
    },
  };

  test(`after a reload, a ${action} whose result is not known is followed, not offered`, async () => {
    const page = openPackagePage(loseAnswer);
    fireEvent.click(await screen.findByRole("button", { name: button }));
    await screen.findByText(NOT_CONFIRMED);
    // Once the page had the time to clear what it no longer needs.
    await pause();
    assert.deepEqual(JSON.parse(localStorage.getItem(key)!), JSON.parse(PENDING));
    page.unmount();

    // A reload disconnects the account.
    let outcome: "unknown" | "passed" = "unknown";
    const { connect } = openPackagePage(
      { ...state, findOutcome: async () => outcome },
      { wallet: null },
    );
    await screen.findByText(NOT_CONFIRMED);
    assert.ok(screen.getByText(about));
    assert.ok(screen.getByText(HASH));
    act(() => connect(stubWallet(ALICE)));
    await screen.findByRole("button", { name: otherToken });
    assert.ok(screen.getByText(NOT_CONFIRMED));
    assert.ok(!offered(button));

    outcome = "passed";
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText(done);
    await waitFor(() => assert.equal(localStorage.getItem(key), null));
  });

  test(`after a lost ${action}, the focus goes to the message and to no other button`, async () => {
    const page = openPackagePage(loseAnswer);
    const pressed = await screen.findByRole("button", { name: button });
    await screen.findByRole("button", { name: otherToken });
    pressed.focus();
    fireEvent.click(pressed);
    await screen.findByText(NOT_CONFIRMED);
    assert.ok(document.activeElement !== offered(otherToken));
    await waitFor(() => assert.match(document.activeElement!.textContent!, new RegExp(`^${NOT_CONFIRMED}`)));
    page.unmount();

    // Nobody pressed anything here.
    openPackagePage(state);
    await screen.findByText(NOT_CONFIRMED);
    await pause();
    assert.ok(document.activeElement === document.body);
  });

  test(`a ${action} that passes at once is forgotten, and its result names it`, async () => {
    let isWaiting = true;
    const { getDeposit, balance } = stubEscrow(state);
    openPackagePage({
      ...state,
      getDeposit: async (...args) => (isWaiting ? getDeposit(...args) : null),
      balance: async (...args) => (isWaiting ? balance(...args) : 0n),
      [action]: async (signer: Parameters<EscrowStub["refund"]>[0]) => {
        signer.beforeSend?.(SIGNED);
        assert.ok(localStorage.getItem(key));
        isWaiting = false;
        return { hash: HASH, value: AMOUNT };
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: button }));
    await screen.findByText(done);
    await screen.findByText(about);
    await waitFor(() => assert.equal(localStorage.getItem(key), null));
  });

  for (const outcome of ["passed", "expired"] as const) {
    test(`each ${action} found ${outcome} says which one it is, when another account is connected`, async () => {
      localStorage.setItem(key, PENDING);
      localStorage.setItem(
        key.replace(XLM.contractId, USDC.contractId),
        JSON.stringify({ ...SIGNED, total: "2 USDC", packages: ["express"] }),
      );
      openPackagePage(
        { ...state, getDeposit: async () => null, findOutcome: async () => outcome },
        { wallet: stubWallet(BOB) },
      );
      const result = outcome === "passed" ? doneForOther : /did not pass: no money moved/;
      await waitFor(() => assert.equal(screen.getAllByText(result).length, 2));
      // Without a receipt, nobody knows how much was sent.
      const [xlm, usdc] = outcome === "passed" ? ["XLM", "USDC"] : ["5 XLM", "2 USDC"];
      assert.ok(screen.getByText(about.replace("5 XLM", xlm!)));
      assert.ok(screen.getByText(about.replace("5 XLM", usdc!)));
      assert.ok(!screen.queryByText(/your account$/));
    });
  }

  test(`a ${action} sent while the page opens is followed`, async () => {
    openPackagePage(state);
    await screen.findByRole("heading", { name: section });
    // Another tab, before this one listens.
    localStorage.setItem(key, PENDING);
    await screen.findByText(NOT_CONFIRMED);
    assert.ok(!offered(button));
  });

  test(`a ${action} from another tab does not hide that a signature is awaited here`, async () => {
    const signature = deferred<void>();
    openPackagePage({
      ...state,
      [action]: async (signer: Parameters<EscrowStub["refund"]>[0]) => {
        await signature.promise;
        signer.beforeSend?.({ ...SIGNED, hash: "cd".repeat(32) });
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: button }));
    await screen.findByText(/Approve it in Varial/);
    await pause();
    act(() => {
      localStorage.setItem(key, PENDING);
      dispatchEvent(new StorageEvent("storage", { key }));
    });
    await settle();
    assert.ok(screen.getByText(/Approve it in Varial/));
    signature.resolve();
    await screen.findByText(NOT_CONFIRMED);
    assert.ok(screen.getByText(HASH));
  });

  for (const outcome of ["failed", "expired", "forgotten"] as const) {
    test(`a ${action} found ${outcome} is explained, forgotten and offered again`, async () => {
      localStorage.setItem(key, PENDING);
      openPackagePage({ ...state, findOutcome: async () => outcome });
      await screen.findByText(
        outcome === "forgotten" ? /Look at it before you try again/ : /did not pass: no money moved/,
      );
      await screen.findByRole("button", { name: button });
      await waitFor(() => assert.equal(localStorage.getItem(key), null));
    });
  }

  for (const from of ["here", "another tab"]) {
    test(`a late answer about an old ${action} changes nothing for the next one, sent from ${from}`, async () => {
      const next = { ...SIGNED, hash: "cd".repeat(32) };
      const transactions = [SIGNED, next];
      const late = deferred<LateOutcome>();
      const answers: (LateOutcome | Promise<LateOutcome>)[] = [late.promise, "expired"];
      openPackagePage({
        ...state,
        [action]: async (signer: Parameters<EscrowStub["refund"]>[0]) => {
          const transaction = transactions.shift()!;
          signer.beforeSend?.(transaction);
          throw new UnconfirmedError("The connection dropped.", transaction.hash, transaction.validUntil);
        },
        findOutcome: async (hash) => (hash === HASH ? answers.shift()! : "unknown"),
      });
      fireEvent.click(await screen.findByRole("button", { name: button }));
      fireEvent.click(await screen.findByRole("button", { name: "Check again" }));
      await screen.findByText(/did not pass: no money moved/);
      await waitFor(() => assert.equal(localStorage.getItem(key), null));
      if (from === "here") fireEvent.click(await screen.findByRole("button", { name: button }));
      else {
        act(() => {
          localStorage.setItem(key, JSON.stringify({ ...JSON.parse(PENDING), ...next }));
          dispatchEvent(new StorageEvent("storage", { key }));
        });
      }
      await screen.findByText(next.hash);
      await settle();

      late.resolve("expired");
      await settle();
      assert.ok(screen.getByText(NOT_CONFIRMED));
      assert.ok(!offered(button));
      assert.equal(JSON.parse(localStorage.getItem(key)!).hash, next.hash);
    });
  }

  test(`a ${action} sent from another tab replaces the button here`, async () => {
    openPackagePage(state);
    await screen.findByRole("button", { name: button });
    // The page listens once it was painted, and reads what is stored just before.
    await pause();
    act(() => {
      localStorage.setItem(key, PENDING);
      dispatchEvent(new StorageEvent("storage", { key }));
    });
    await screen.findByText(NOT_CONFIRMED);
    assert.ok(!offered(button));
  });

  test(`a press sends no second ${action} when another tab just sent one`, async () => {
    let sent = 0;
    openPackagePage({
      ...state,
      [action]: async () => {
        sent++;
        return { hash: HASH, value: AMOUNT };
      },
    });
    const press = await screen.findByRole("button", { name: button });
    // The browser has not told this tab yet.
    localStorage.setItem(key, PENDING);
    fireEvent.click(press);
    await screen.findByText(NOT_CONFIRMED);
    assert.equal(sent, 0);
  });

  test(`presses on a ${action} while the account signs ask for one signature`, async () => {
    const signature = deferred<string>();
    let asked = 0;
    const wallet = stubWallet(ALICE, () => {
      asked++;
      return signature.promise;
    });
    openPackagePage(state, { wallet });
    const press = await screen.findByRole("button", { name: button });
    fireEvent.click(press);
    fireEvent.click(press);
    await screen.findByText(/Approve it in Varial/);
    assert.equal(localStorage.getItem(key), null, "only the guard stops the next press");
    fireEvent.click(screen.getByRole("button", { name: button }));
    await settle();
    assert.equal(asked, 1);
    signature.resolve("signed");
    await screen.findByText(done);
    assert.equal(asked, 1);
  });

  test(`a ${action} that another tab sends during the signature is shown, and this one stops`, async () => {
    let sent = 0;
    openPackagePage({
      ...state,
      [action]: async (signer: Parameters<EscrowStub["refund"]>[0]) => {
        localStorage.setItem(key, PENDING);
        signer.beforeSend?.({ ...SIGNED, hash: "cd".repeat(32) });
        sent++;
        return { hash: HASH, value: AMOUNT };
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: button }));
    await screen.findByText(NOT_CONFIRMED);
    assert.ok(screen.getByText(HASH));
    assert.ok(!screen.queryByRole("alert"));
    assert.equal(sent, 0);
  });

  for (const [other, page] of Object.entries({
    "another package": { name: "react" },
    "the same package in test data": { testData: true },
  })) {
    test(`a pending ${action} does not block ${other}`, async () => {
      localStorage.setItem(key, PENDING);
      openPackagePage(state, page);
      await screen.findByRole("button", { name: button });
      await settle();
      assert.ok(!screen.queryByText(NOT_CONFIRMED));
    });
  }

  test(`a pending payment does not block a ${action}`, async () => {
    localStorage.setItem("bumptip:pending", PENDING);
    openPackagePage(state);
    await screen.findByRole("button", { name: button });
    assert.ok(!screen.queryByText(NOT_CONFIRMED));
    assert.equal(localStorage.getItem("bumptip:pending"), PENDING);
  });

  test(`a pending ${action} does not block another token`, async () => {
    openPackagePage(loseAnswer);
    fireEvent.click(await screen.findByRole("button", { name: button }));
    await screen.findByText(NOT_CONFIRMED);
    assert.ok(!offered(button));
    fireEvent.click(screen.getByRole("button", { name: otherToken }));
    await waitFor(() => assert.equal(screen.getAllByText(NOT_CONFIRMED).length, 2));
    assert.ok(localStorage.getItem(key.replace(XLM.contractId, USDC.contractId)));
  });

  test(`without storage, a ${action} is still remembered until the tab is closed`, async () => {
    const allowStorage = blockStorage();
    try {
      const page = openPackagePage(loseAnswer);
      fireEvent.click(await screen.findByRole("button", { name: button }));
      await screen.findByText(NOT_CONFIRMED);
      page.unmount();

      openPackagePage({ ...state, findOutcome: async () => "passed" }, { wallet: null });
      await screen.findByText(doneForOther);
      await settle();
    } finally {
      allowStorage();
    }
  });
}

test("a pending refund does not block the refund of another account", async () => {
  localStorage.setItem(ACTIONS.refund.key, PENDING);
  openPackagePage({ getDeposit: paidAt(1) }, { wallet: stubWallet(BOB) });
  await screen.findByRole("button", { name: "Take back 5 XLM" });
  // The other one is still followed.
  assert.ok(screen.getByText(ACTIONS.refund.about));
  assert.ok(screen.getByText(NOT_CONFIRMED));
});

for (const [when, isTold] of Object.entries({ "while the page opens": false, later: true })) {
  test(`the refund that another account sends from another tab is shown, ${when}`, async () => {
    // A package that no other test opened: this tab never heard of the refund.
    const name = isTold ? "told-later" : "told-never";
    const key = ACTIONS.refund.key.replace("express", name);
    openPackagePage({ getDeposit: paidAt(1) }, { name, wallet: stubWallet(BOB) });
    await screen.findByRole("heading", { name: "Your payments" });
    if (isTold) await pause();
    act(() => {
      localStorage.setItem(key, PENDING);
      if (isTold) dispatchEvent(new StorageEvent("storage", { key }));
    });
    await screen.findByText(NOT_CONFIRMED);
    assert.ok(screen.getByText(ACTIONS.refund.about));
  });
}

test("a release that is under way is not offered to another account: it empties the same pot", async () => {
  localStorage.setItem(ACTIONS.release.key, PENDING);
  openPackagePage(ACTIONS.release.state, { wallet: stubWallet(BOB) });
  await screen.findByRole("button", { name: "Send 2 USDC" });
  assert.ok(!offered("Send 5 XLM"));
});

test("what other sites of the host stored does not break the page", async () => {
  const start = `bumptip:pending:refund:express:${XLM.contractId}`;
  localStorage.setItem(`${start}:not-an-account`, PENDING);
  localStorage.setItem(start, PENDING);
  localStorage.setItem(`${start}:${BOB}`, "{");
  openPackagePage({ getDeposit: paidAt(1) });
  await screen.findByRole("button", { name: "Take back 5 XLM" });
  assert.ok(!screen.queryByText(NOT_CONFIRMED));
});
