import "../../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fireEvent, screen, within } from "@testing-library/preact";
import { XLM } from "bumptip/core/deployments.ts";
import { UserError } from "bumptip/core/user-error.ts";
import { AMOUNT, LOST, openPackagePage, RIPE_CLAIM, SOON } from "../../test/package-page.tsx";
import {
  ALICE,
  BOB,
  deferred,
  HASH,
  LEDGER_TIME,
  SIGNED,
  USDC,
  type EscrowStub,
} from "../../test/stubs.tsx";

const SEND = { name: "Send 5 XLM" };
const SENT = "The money was sent to the claimed address";
const getClaim = async () => RIPE_CLAIM;

/** What waits for the package: 5 XLM, until `isSent`. */
const balanceUntil = (isSent: () => boolean): EscrowStub["balance"] => async (_name, token) =>
  token === XLM.contractId && !isSent() ? AMOUNT : 0n;

test("the money goes to the claimed address, once", async () => {
  const asked: unknown[] = [];
  openPackagePage({
    getClaim,
    balance: balanceUntil(() => asked.length > 0),
    release: async (signer, name, token) => {
      asked.push([signer.address, name, token]);
      signer.beforeSend?.(SIGNED);
      return { hash: HASH, value: AMOUNT };
    },
  });
  const release = await screen.findByRole("button", SEND);
  const section = screen.getByRole("region", { name: "Send the money to the claimed address" });
  assert.ok(within(section).getByText(BOB));
  // Nothing is awaited: the page has not rendered again between them.
  fireEvent.click(release);
  fireEvent.click(release);
  await screen.findByText(SENT);
  assert.deepEqual(asked, [[ALICE, "express", XLM.contractId]]);
  // The page read the contract again: the message stays, the button goes.
  await screen.findByText(/^Nothing waits for this package now/);
  assert.ok(!screen.queryByRole("button", SEND));
  assert.ok(screen.getByText(SENT));
});

test("the release button appears by itself when the delay ends, and stays", async () => {
  let readings = 0;
  const page = openPackagePage({
    getClaim: async () => ({ sequence: 1, payout: BOB, releaseAt: LEDGER_TIME + 2 }),
    // The page reads again at the end of the delay, before the network closed a ledger.
    ledgerTime: async () => LEDGER_TIME + (readings++ === 0 ? 0 : 1),
  });
  await screen.findByText(/left, until/);
  assert.ok(!screen.queryByRole("button", SEND));
  await screen.findByRole("button", SEND, SOON);
  assert.ok(page.age() >= 2000, `the button appeared after ${Math.round(page.age())} ms`);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(readings, 2);
  assert.ok(screen.queryByRole("button", SEND));
});

test("a release that fails says so and can be asked again", async () => {
  let tries = 0;
  openPackagePage({
    getClaim,
    release: async () => {
      if (tries++ === 0) throw new UserError("Testnet is busy (429). Nothing changed.");
      return { hash: HASH, value: AMOUNT };
    },
  });
  fireEvent.click(await screen.findByRole("button", SEND));
  assert.match((await screen.findByRole("alert")).textContent!, /Testnet is busy/);
  fireEvent.click(screen.getByRole("button", SEND));
  await screen.findByText(SENT);
});

test("a release whose answer was lost is followed to its result, not called a failure", async () => {
  const outcome = deferred<"passed">();
  openPackagePage({
    getClaim,
    release: async () => {
      throw LOST;
    },
    findOutcome: () => outcome.promise,
  });
  fireEvent.click(await screen.findByRole("button", SEND));
  await screen.findByText("Sent, but not confirmed yet");
  assert.ok(!screen.queryByRole("button", SEND));
  assert.ok(!screen.queryByRole("alert"));
  assert.ok(!screen.queryByText(SENT));
  outcome.resolve("passed");
  await screen.findByText(SENT);
});

test("a release that passed while the page was reloaded says so, and is not offered again", async () => {
  let isSent = false;
  const answer = deferred<{ hash: string; value: bigint }>();
  const replaced: Partial<EscrowStub> = {
    getClaim,
    balance: balanceUntil(() => isSent),
    release: (signer) => {
      signer.beforeSend?.(SIGNED);
      return answer.promise;
    },
    findOutcome: async () => "passed",
  };
  const page = openPackagePage(replaced);
  fireEvent.click(await screen.findByRole("button", SEND));
  await screen.findByText(/^Sent to testnet/);
  page.unmount();
  isSent = true;

  openPackagePage(replaced);
  await screen.findByText(/^Nothing waits for this package now/);
  await screen.findByText(SENT);
  assert.ok(!screen.queryByRole("button", SEND));
  answer.resolve({ hash: HASH, value: AMOUNT });
});

test("without an account, the page asks for one before it offers to send", async () => {
  openPackagePage({ getClaim }, { wallet: null });
  await screen.findByRole("heading", { name: "Send the money to the claimed address" });
  assert.ok(!screen.queryByRole("button", SEND));
  assert.ok(screen.getByRole("button", { name: "Create a throwaway account" }));
});

test("the result says what the contract sent, not what the page had read", async () => {
  openPackagePage({ getClaim, release: async () => ({ hash: HASH, value: 6_0000000n }) });
  fireEvent.click(await screen.findByRole("button", SEND));
  await screen.findByText("6 XLM for the claimed address.");
  assert.ok(!screen.queryByText("5 XLM for the claimed address."));
});

test("each token that waits is sent on its own", async () => {
  const asked: string[] = [];
  openPackagePage({
    getClaim,
    balance: async (_name, token) => (token === USDC.contractId ? 2_0000000n : AMOUNT),
    release: async (_signer, _name, token) => {
      asked.push(token);
      return { hash: HASH, value: 1n };
    },
  });
  await screen.findByRole("button", SEND);
  fireEvent.click(screen.getByRole("button", { name: "Send 2 USDC" }));
  await screen.findByText(SENT);
  assert.deepEqual(asked, [USDC.contractId]);
});

test("the button says that a release is under way, from the signature to the answer", async () => {
  const signature = deferred<void>();
  const answer = deferred<{ hash: string; value: bigint }>();
  openPackagePage({
    getClaim,
    release: async (signer) => {
      await signature.promise;
      signer.beforeSend?.(SIGNED);
      return answer.promise;
    },
  });
  const isBusy = () => screen.getByRole("button", SEND).getAttribute("aria-busy");
  fireEvent.click(await screen.findByRole("button", SEND));
  await screen.findByText(/Approve it in Varial/);
  assert.equal(isBusy(), "true");
  signature.resolve();
  await screen.findByText(/^Sent to testnet/);
  assert.equal(isBusy(), "true");
  answer.resolve({ hash: HASH, value: AMOUNT });
  await screen.findByText(SENT);
  assert.equal(isBusy(), "false");
});
