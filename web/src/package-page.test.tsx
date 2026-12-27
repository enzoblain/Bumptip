import "../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fireEvent, screen, waitFor, within } from "@testing-library/preact";
import npm from "../../contracts/npm-signature.json" with { type: "json" };
import recorded from "../../contracts/recorded-claim.json" with { type: "json" };
import { fromHex } from "bumptip/core/bytes.ts";
import { TEST_DEPLOYMENT, XLM } from "bumptip/core/deployments.ts";
import type { PackageEvent } from "bumptip/core/history.ts";
import { UserError } from "bumptip/core/user-error.ts";
import { busyOnce } from "../test/busy-once.ts";
import { AMOUNT, openPackagePage, RIPE_CLAIM, SOON } from "../test/package-page.tsx";
import { ALICE, BOB, deferred, HASH, LEDGER_TIME, renderPage, settle, stubEscrow, stubMode } from "../test/stubs.tsx";
import { PackagePage } from "./package-page.tsx";

const region = (name: string) => screen.findByRole("region", { name });
/** The step of the claim that the page says is under way. */
const currentStep = (claim: HTMLElement) => claim.querySelector('[aria-current="step"] h3')?.textContent;

/** A claim published on npm, with the signature of a real version. */
const findClaim = async () => ({
  claim: { sequence: 3, address: BOB, version: `0.0.0-stellar.3.${BOB}` },
  manifest: npm.published,
});

test("a package without a claim shows its money, its history and how to pay it", async () => {
  openPackagePage({
    history: async () => ({
      since: LEDGER_TIME - 86_400,
      events: [
        { type: "funded", hash: HASH, time: LEDGER_TIME - 60, payer: ALICE, token: XLM.contractId, amount: AMOUNT },
        { type: "funded", hash: "cd".repeat(32), time: LEDGER_TIME - 90, payer: ALICE, token: BOB, amount: 1n },
      ],
    }),
  });
  const money = await region("Money waiting");
  assert.ok(await within(money).findByText("5 XLM"));
  const pay = await within(money).findByRole("link", { name: "Pay this package" });
  assert.equal(pay.getAttribute("href"), "#/pay/express");

  const claim = await region("Claim");
  assert.ok(within(claim).getByText("Nobody has claimed this package yet."));
  assert.equal(currentStep(claim), "Published Now");
  assert.ok(!screen.queryByRole("region", { name: "Send the money to the claimed address" }));

  const activity = await region("Recent activity");
  const [, known, unknown] = await within(activity).findAllByRole("row");
  assert.match(known!.textContent!, /^5 XLM paid by GDDY…JTPR/);
  assert.match(unknown!.textContent!, /^An unknown token paid by/);
  assert.match(within(known!).getByRole("link").getAttribute("href")!, new RegExp(`/tx/${HASH}$`));
  assert.ok(await region("Are you the author?"));
});

test("a busy package lists its latest 20 events, and says how many there are", async () => {
  const events = Array.from({ length: 23 }, (_, index) => ({
    ...{ type: "funded" as const, hash: String(index).padStart(64, "0"), time: LEDGER_TIME - 60 - index },
    ...{ payer: ALICE, token: XLM.contractId, amount: AMOUNT },
  }));
  openPackagePage({ history: async () => ({ since: LEDGER_TIME - 86_400, events }) });
  const activity = await region("Recent activity");
  await within(activity).findByText("The latest 20 of 23 events.");
  assert.equal(within(activity).getAllByRole("row").length, 1 + 20);
});

test("a claim shows its whole address and the step it reached", async () => {
  openPackagePage({ getClaim: async () => ({ ...RIPE_CLAIM, releaseAt: LEDGER_TIME + 3600 }) });
  const claim = await region("Claim");
  assert.ok(within(claim).getByText(BOB));
  assert.equal(currentStep(claim), "Public delay Now");
  assert.ok(within(claim).getByText(/^1 h left, until|^59 min \d+ s left, until/));
});

test("a name that npm does not have cannot be paid", async () => {
  openPackagePage({}, { isPublic: async () => false });
  await screen.findByText("npm has no public package with this name");
  assert.ok(within(await region("Money waiting")).getByText("5 XLM"));
  assert.ok(!screen.queryByRole("link", { name: "Pay this package" }));
});

test("without an answer from npm, the money is shown but cannot be added to", async () => {
  let fails = true;
  const isPublic = async () => {
    if (fails) throw new UserError("npm did not answer.");
    return true;
  };
  openPackagePage({}, { isPublic });
  assert.match((await screen.findByRole("alert")).textContent!, /npm could not be read.*npm did not answer/);
  assert.ok(await within(await region("Money waiting")).findByText("5 XLM"));
  assert.ok(!screen.queryByRole("link", { name: "Pay this package" }));
  fails = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("link", { name: "Pay this package" });
});

test("a contract that cannot be read is not shown as an empty one", async () => {
  let fails = true;
  openPackagePage({
    getClaim: async () => {
      if (fails) throw new UserError("The server gave no answer.");
      return null;
    },
  });
  assert.match((await screen.findByRole("alert")).textContent!, /The contract could not be read/);
  assert.ok(!screen.queryByText(/^Nothing waits/));
  assert.ok(!screen.queryByRole("region", { name: "Claim" }));
  fails = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  assert.ok(await region("Claim"));
  assert.ok(!screen.queryByRole("alert"));
});

test("\"Refresh\" reads everything again", async () => {
  let balance = 0n;
  let isPublic = false;
  let events: PackageEvent[] = [];
  openPackagePage(
    {
      balance: async (_name, token) => (token === XLM.contractId ? balance : 0n),
      history: async () => ({ since: LEDGER_TIME - 86_400, events }),
    },
    { isPublic: async () => isPublic, findClaim: async () => (isPublic ? findClaim() : null) },
  );
  await screen.findByText(/^Nothing waits for this package now/);
  await screen.findByText("Nothing happened to this package since then.");
  await screen.findByText("npm has no public package with this name");
  balance = AMOUNT;
  isPublic = true;
  events = [{ type: "refunded", hash: HASH, time: LEDGER_TIME, payer: ALICE, token: XLM.contractId, amount: 1n }];
  fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
  await screen.findByText("5 XLM");
  await screen.findByText(/^0\.0000001 XLM taken back by/);
  await screen.findByText(/^A newer claim is published/);
  await screen.findByRole("link", { name: "Pay this package" });
});

test("an answer that comes after a newer one is dropped", async () => {
  const late = deferred<bigint>();
  const balances = [Promise.resolve(0n), late.promise, Promise.resolve(AMOUNT)];
  openPackagePage({ balance: (_name, token) => (token === XLM.contractId ? balances.shift()! : Promise.resolve(0n)) });
  await screen.findByText(/^Nothing waits for this package now/);
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  fireEvent.click(await screen.findByRole("button", { name: "Refreshing…" }));
  await screen.findByText("5 XLM");
  late.resolve(1n);
  await settle();
  assert.ok(screen.getByText("5 XLM"));
});

test("a claim that npm signed and nobody submitted comes with its command", async () => {
  openPackagePage({ npmKey: async () => fromHex(npm.contract.publicKey) }, { findClaim });
  await screen.findByText("A newer claim is published and not submitted yet");
  const claim = await region("Claim");
  assert.ok(within(claim).getByText(BOB));
  assert.ok(within(claim).getByText(`npx --no bumptip claim express@0.0.0-stellar.3.${BOB}`));
  assert.ok(!within(claim).queryByText(/instead of the one above/));
  assert.ok(within(claim).getByText(/Check with the author that this address is theirs first\./));
  assert.ok(within(claim).getByText(/only reads the version that npm's/));
});

test("servers that are busy for a moment hide nothing of the page", async () => {
  const { getClaim, ledgerTime, history } = stubEscrow();
  openPackagePage(
    {
      getClaim: busyOnce(getClaim),
      ledgerTime: busyOnce(ledgerTime),
      history: busyOnce(history),
      balance: busyOnce(async () => AMOUNT),
      npmKey: busyOnce(async () => fromHex(npm.contract.publicKey)),
    },
    { findPackage: busyOnce(async () => ({ authorPage: null })), findClaim: busyOnce(findClaim) },
  );
  await screen.findByText("A newer claim is published and not submitted yet", {}, SOON);
  await screen.findByText("Nothing happened to this package since then.", {}, SOON);
  await screen.findByRole("link", { name: "Pay this package" }, SOON);
  assert.ok(!screen.queryByRole("alert"));
});

test("a published claim for another address says that it would redirect the payments", async () => {
  openPackagePage(
    { npmKey: async () => fromHex(npm.contract.publicKey), getClaim: async () => ({ ...RIPE_CLAIM, payout: ALICE }) },
    { findClaim },
  );
  await screen.findByText("A newer claim is published and not submitted yet");
  assert.ok(within(await region("Claim")).getByText(/go to this address instead of the one above/));
});

test("an author whose claim is stale learns why it does not count", async () => {
  const npmKey = async () => fromHex(npm.contract.publicKey);
  // The published claim has number 3 and pays BOB.
  const page = openPackagePage({ npmKey, getClaim: async () => ({ ...RIPE_CLAIM, sequence: 5, payout: ALICE }) }, { findClaim });
  await screen.findByText("Another claim is published, but the contract would refuse it");
  const claim = await region("Claim");
  assert.ok(within(claim).getByText(/number is too small: .* from 6 to 105 now/));
  assert.ok(within(claim).getByRole("link", { name: /^take the claim back/ }));
  assert.ok(!within(claim).queryByRole("button", { name: "Copy command" }));
  page.unmount();

  // An older claim of the address that stands is no news, nor is the standing one.
  for (const sequence of [3, 5]) {
    const same = openPackagePage({ npmKey, getClaim: async () => ({ ...RIPE_CLAIM, sequence }) }, { findClaim });
    await region("Claim");
    await settle();
    assert.ok(!screen.queryByText(/claim is published/));
    same.unmount();
  }
});

test("a signed claim whose number is out of reach is not to be submitted", async () => {
  const far = async (sequence: number) => ({
    ...(await findClaim()),
    claim: { sequence, address: BOB, version: `0.0.0-stellar.${sequence}.${BOB}` },
  });
  const open = (sequence: number, getClaim: () => Promise<typeof RIPE_CLAIM | null>) =>
    openPackagePage({ npmKey: async () => fromHex(npm.contract.publicKey), getClaim }, { findClaim: () => far(sequence) });

  // RIPE_CLAIM has number 1.
  const page = open(102, async () => RIPE_CLAIM);
  await screen.findByText("A newer claim is published, but the contract would refuse it");
  const claim = await region("Claim");
  assert.ok(within(claim).getByText(/only accepts numbers from 2 to 101 now/));
  assert.ok(!within(claim).queryByRole("button", { name: "Copy command" }));
  assert.ok(!within(claim).queryByText(/Anyone can submit it/));
  page.unmount();

  const first = open(101, async () => null);
  await screen.findByText(/only accepts numbers from 0 to 100 now/);
  first.unmount();

  open(101, async () => RIPE_CLAIM);
  await screen.findByText("A newer claim is published and not submitted yet");
});

test("the author learns which numbers are accepted and how to take a claim back", async () => {
  openPackagePage();
  const help = await region("Are you the author?");
  assert.ok(within(help).getByText(/a first claim up to 100, then at most 100 above the claim that stands/));
  assert.match(within(help).getByRole("link", { name: /^take the claim back/ }).getAttribute("href")!, /contract\.md#take-a-claim-back$/);
});

test("a published claim that the contract would refuse is not to be submitted", async () => {
  const published = { ...(await findClaim()).manifest, integrity: "sha512-altered" };
  openPackagePage(
    { npmKey: async () => fromHex(npm.contract.publicKey) },
    { findClaim: async () => ({ ...(await findClaim()), manifest: published }) },
  );
  await screen.findByText("A newer claim is published, but the contract would refuse it");
  assert.ok(!within(await region("Claim")).queryByRole("button", { name: "Copy command" }));
});

test("a published claim that is both stale and unsigned is refused for its number, which its author can change", async () => {
  // Without `npmKey`, the contract trusts another key. The published claim has number 3 and pays BOB.
  openPackagePage({ getClaim: async () => ({ ...RIPE_CLAIM, sequence: 5, payout: ALICE }) }, { findClaim });
  await screen.findByText("Another claim is published, but the contract would refuse it");
  const claim = await region("Claim");
  assert.ok(within(claim).getByText(/number is too small: .* from 6 to 105 now/));
  assert.ok(!within(claim).queryByText(/signature does not match/));
  assert.ok(!within(claim).queryByRole("button", { name: "Copy command" }));
});

/** Opens the recorded example a month later, with the claim that the contract holds then. */
function openExample(standing: typeof RIPE_CLAIM | null) {
  const mode = stubMode(
    stubEscrow({
      getClaim: async () => standing,
      // Someone paid it since: this does not reopen the recorded claim.
      balance: async () => AMOUNT,
      ledgerTime: async () => recorded.recordedAt + 30 * 86_400,
      history: async () => ({ since: recorded.recordedAt + 23 * 86_400, events: [] }),
    }),
    { testData: true, deployment: TEST_DEPLOYMENT },
  );
  return renderPage(<PackagePage mode={mode} name={recorded.package} />, null);
}

test("the recorded example keeps its steps once servers have forgotten them", async () => {
  openExample(recorded.claim);
  const activity = await region("Recent activity");
  await waitFor(() => assert.equal(within(activity).getAllByRole("row").length, 1 + recorded.events.length));
  assert.ok(within(activity).getByText(/sent to the claimed address.*\(recorded\)$/));
  const claim = await region("Claim");
  assert.ok(within(claim).getByText(/^The money was sent to the claimed address\./));
  assert.ok(within(claim).getByText("Now, this claim still stands."));
  assert.ok(!screen.queryByRole("link", { name: "Pay this package" }));
});

test("the recorded example stays a record of what happened once another claim stands", async () => {
  // Its delay is running: the recorded steps must not follow it.
  const taken = { sequence: 57, payout: BOB, releaseAt: recorded.recordedAt + 31 * 86_400 };
  const page = openExample(taken);
  const claim = await region("Claim");
  assert.ok(within(claim).getByText(recorded.claim.payout));
  assert.ok(within(claim).getByText(/^The money was sent to the claimed address\./));
  assert.equal(currentStep(claim), undefined);
  assert.match(claim.textContent!, new RegExp(`Now, another claim stands: number 57, which pays ${BOB}`));
  page.unmount();

  openExample(null);
  assert.ok(within(await region("Claim")).getByText("Now, the contract holds no claim for this package."));
});
