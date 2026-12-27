/** The message for an author, on both pages that offer it: what is read, and what is copied. */
import "../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fireEvent, screen, waitFor, within } from "@testing-library/preact";
import npm from "../../contracts/npm-signature.json" with { type: "json" };
import { UserError } from "../../cli/src/core/user-error.ts";
import { button, CLAIM, heading, openFundPage, openReview, PENDING, PENDING_KEY } from "../test/fund-page.tsx";
import { AMOUNT, openPackagePage, RIPE_CLAIM } from "../test/package-page.tsx";
import { BOB, settle } from "../test/stubs.tsx";
import { parseRoute } from "./route.ts";

/** A claim published on npm. Its signature does not matter here. */
const findClaim = async () => ({
  claim: { sequence: 3, address: BOB, version: `0.0.0-stellar.3.${BOB}` },
  manifest: npm.published,
});
const TITLE = "Tell the author";
const ISSUES = "https://github.com/babel/babel/issues";
const findSection = () => screen.findByRole("region", { name: TITLE });
const readMessage = (section: HTMLElement) => within(section).getByText(/^Hello,/).textContent!;

/** Gives the page a clipboard, and returns what is copied to it. */
function stubClipboard(writeText?: () => Promise<void>): string[] {
  const copied: string[] = [];
  const clipboard = { writeText: writeText ?? (async (text: string) => void copied.push(text)) };
  Object.assign(navigator, { clipboard });
  return copied;
}

async function assertNoMessage() {
  await settle();
  assert.ok(!screen.queryByRole("region", { name: TITLE }));
  assert.ok(!screen.queryByRole("button", { name: "Copy message" }));
}

/** Pays one package without a file, as "Pay this package" does. */
async function payOne(name: string, ...[escrow, mode]: Parameters<typeof openFundPage>) {
  openFundPage(escrow, { name, ...mode });
  await screen.findByRole("heading", { name: "1 package to pay" });
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  fireEvent.click(button("Pay 10 XLM"));
  await heading(`10 XLM set aside for ${name}`);
}

test("the page of a package gives the whole message, and copies what it shows", async () => {
  const copied = stubClipboard();
  openPackagePage({}, { name: "@babel/core", findPackage: async () => ({ authorPage: ISSUES }) });
  const section = await findSection();
  const message = `Hello,

The npm package \`@babel/core\` has 5 XLM waiting on Bumptip, an open source hackathon project to pay npm packages whose authors have not signed up.

This is Stellar TESTNET play money: it has no value.

The package's page: https://enzoblain.github.io/Bumptip/#/package/%40babel%2Fcore
How to collect: https://github.com/enzoblain/Bumptip/blob/main/docs/cli.md#claim-the-money-of-your-package

Nobody has to sign up. Whoever can publish the package collects by publishing an extra version, whose number holds their Stellar address, then submitting it to the contract. This starts a public delay, during which payers can still take their money back; after it, the money can be sent to that address. npm accepted and signed such a version of this project's own package, the only one tried so far.

You can ignore this message: if nobody claims the package, payers can take their money back 180 days after their latest payment.`;
  assert.equal(readMessage(section), message);
  assert.deepEqual(parseRoute(/#\S+core/.exec(message)![0]), { testData: false, page: "package", name: "@babel/core" });

  assert.equal(within(section).getByRole("status").textContent, "");
  fireEvent.click(within(section).getByRole("button", { name: "Copy message" }));
  await within(section).findByText("Copied");
  assert.deepEqual(copied, [message]);

  const link = within(section).getByRole("link");
  assert.equal(link.getAttribute("href"), ISSUES);
  assert.match(link.textContent!, /^github\.com\/babel\/babel\/issues/);
});

test("a browser that refuses to copy leaves the message to select", async () => {
  stubClipboard(() => Promise.reject(new Error("NotAllowedError")));
  openPackagePage();
  const section = await findSection();
  fireEvent.click(within(section).getByRole("button", { name: "Copy message" }));
  await within(section).findByText("The browser refused: select the text to copy it");
  assert.ok(!within(section).queryByText("Copied"));
  assert.match(readMessage(section), /`express` has 5 XLM waiting/);
});

test("both tokens are named when both wait, and a new amount is not said to be copied", async () => {
  const copied = stubClipboard();
  let amount = AMOUNT;
  openPackagePage({ balance: async () => amount });
  const section = await findSection();
  assert.match(readMessage(section), /`express` has 5 XLM and 5 USDC waiting/);
  fireEvent.click(within(section).getByRole("button", { name: "Copy message" }));
  await within(section).findByText("Copied");

  amount = 12_5000000n;
  fireEvent.click(button("Refresh"));
  await waitFor(() => assert.match(readMessage(section), /has 12\.5 XLM and 12\.5 USDC waiting/));
  assert.ok(!within(section).queryByText("Copied"));
  assert.equal(copied.length, 1);
});

test("without a link that can be shown, the message stands alone", async () => {
  openPackagePage();
  assert.ok(!within(await findSection()).queryByRole("link"));
});

for (const [why, ...page] of [
  ["is claimed", { getClaim: async () => RIPE_CLAIM }],
  ["has no money", { balance: async () => 0n }],
  ["is test data", {}, { testData: true }],
  ["has a claim on npm that nobody submitted", {}, { findClaim }],
  ["may have a claim that npm did not show", {}, { findClaim: () => Promise.reject(new UserError("No answer.")) }],
  ["is not on npm", {}, { findPackage: async () => null }],
] as [string, ...Parameters<typeof openPackagePage>][]) {
  test(`the page of a package that ${why} has no message`, async () => {
    openPackagePage(...page);
    await screen.findByRole("region", { name: "Claim" });
    await assertNoMessage();
  });
}

test("a payment to one package gives the message with what was just paid", async () => {
  const copied = stubClipboard();
  await payOne("@babel/core", {}, { findPackage: async () => ({ authorPage: ISSUES }) });
  const section = await findSection();
  assert.match(readMessage(section), /^Hello,\n\nThe npm package `@babel\/core` has at least 10 XLM waiting on Bumptip/);
  assert.equal(within(section).getByRole("link").getAttribute("href"), ISSUES);
  fireEvent.click(within(section).getByRole("button", { name: "Copy message" }));
  await within(section).findByText("Copied");
  assert.deepEqual(copied, [readMessage(section)]);
});

for (const [which, ...page] of [
  ["to a claimed package", { getClaim: async () => CLAIM }],
  ["of test data", {}, { testData: true }],
] as [string, ...Parameters<typeof openFundPage>][]) {
  test(`a payment ${which} speaks of no message`, async () => {
    await payOne("express", ...page);
    await assertNoMessage();
    assert.ok(!screen.queryByText(/message/));
  });
}

test("a payment to several packages leads to the message of each, without printing any", async () => {
  openFundPage();
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
  await assertNoMessage();
  assert.ok(screen.getByText(/while a package has no claim, its page has a message that you can send/));
  assert.equal(screen.getByRole("link", { name: "express" }).getAttribute("href"), "#/package/express");
});

test("a payment found after a reload, whose claims were not read, leads to the package's page", async () => {
  localStorage.setItem(PENDING_KEY, JSON.stringify(PENDING));
  openFundPage({ findOutcome: async () => "passed" });
  await heading("7 XLM set aside for left-pad");
  await assertNoMessage();
  assert.ok(screen.getByText(/its page has a message that you can send/));
});
