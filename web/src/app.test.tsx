import "../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { ALICE, LEDGER_TIME, SIGNED, stubEscrow, stubMode } from "../test/stubs.tsx";
import { installVarial } from "../test/varial.ts";
import { App } from "./app.tsx";
import { REAL, TEST } from "./mode.ts";

const openApp = (hash: string) => {
  location.hash = hash;
  return render(<App />);
};
const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });
/** The title of the tab follows the page, a moment later. */
const titled = (title: string) => waitFor(() => assert.equal(document.title, title));
const header = () => within(screen.getByRole("banner"));

beforeEach(() => {
  // The app picks its mode itself: its servers are replaced there.
  Object.assign(REAL, stubMode(stubEscrow()));
  Object.assign(TEST, stubMode(stubEscrow(), { testData: true }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

test("the header leads from page to page and says which one is open", async () => {
  openApp("#/");
  await heading(/^Pay the npm packages you use/);
  await titled("Pay your dependencies · Bumptip");
  assert.equal(header().getByRole("link", { current: "page" }).textContent, "Pay packages");
  assert.ok(header().getByText("Testnet, no real money"));

  location.hash = header().getByRole("link", { name: "Find a package" }).getAttribute("href")!;
  await heading("Find a package");
  await titled("Find a package · Bumptip");
  assert.equal(header().getByRole("link", { current: "page" }).textContent, "Find a package");
  assert.equal(document.activeElement, screen.getByRole("main"));
});

test("a search opens the page of the package", async () => {
  openApp("#/package");
  fireEvent.input(await screen.findByLabelText("Package name"), { target: { value: "left-pad" } });
  fireEvent.click(screen.getByRole("button", { name: "Show package" }));
  await heading("left-pad");
  await titled("left-pad · Bumptip");
});

test("an account connected on one page is in the header and on the next page", async (t) => {
  t.after(installVarial(ALICE));
  openApp("#/package/express");
  fireEvent.click(await screen.findByRole("button", { name: "Connect Varial" }));
  await header().findByText("Testnet, GDDY…JTPR");
  location.hash = "#/package/react";
  await heading("react");
  await screen.findByText(/The account GDDY…JTPR has nothing waiting/);
  fireEvent.click(header().getByRole("link", { name: "Bumptip" }));
  assert.ok(header().getByText("Testnet, GDDY…JTPR"));
});

test("test data is announced on its pages, and only there", async () => {
  openApp("#/test-data/package/express");
  await heading("Test data: express");
  await titled("TEST DATA: express · Bumptip");
  const banner = screen.getByRole("note");
  assert.match(banner.textContent!, /Nothing here comes from npm/);
  location.hash = within(banner).getByRole("link", { name: "Leave test data" }).getAttribute("href")!;
  await heading(/^Pay the npm packages/);
  assert.ok(!screen.queryByRole("note"));
});

test("each mode links to its own contract, which holds the money", async () => {
  const deployed = (contractId: string) => ({ deployment: { ...REAL.deployment, contractId } });
  Object.assign(REAL, deployed("CNPM"));
  Object.assign(TEST, deployed("CTEST"));
  openApp("#/package");
  const link = (name: RegExp) => screen.findByRole("link", { name });
  assert.match((await link(/^this contract/)).getAttribute("href")!, /testnet\/contract\/CNPM$/);
  location.hash = "#/test-data/package";
  assert.match((await link(/^the test contract/)).getAttribute("href")!, /testnet\/contract\/CTEST$/);
});

test("an address that leads nowhere offers a way on", async () => {
  openApp("#/package/%2E%2E");
  await heading("Page not found");
  const link = within(screen.getByRole("main")).getByRole("link", { name: "Find a package" });
  assert.equal(link.getAttribute("href"), "#/package");
});

test("after a reload, the pay page starts with the payment under way, not with a form", async () => {
  const pending = { ...SIGNED, validUntil: LEDGER_TIME + 180, total: "7 XLM", packages: ["left-pad"] };
  localStorage.setItem("bumptip:pending", JSON.stringify(pending));
  openApp("#/pay/express");
  await heading("Your last payment");
  assert.ok(screen.getByText("7 XLM for left-pad."));
  assert.ok(!screen.queryByRole("button", { name: /review payment|list packages/i }));
});

test("one package's page leaves nothing on the next one's", async () => {
  REAL.escrow.getClaim = async (name) =>
    name === "express" ? { sequence: 41, payout: ALICE, releaseAt: LEDGER_TIME - 60 } : null;
  openApp("#/package/express");
  await screen.findByText("41");
  location.hash = "#/package/react";
  await heading("react");
  await screen.findByText("Nobody has claimed this package yet.");
  assert.ok(!screen.queryByText("41"));
});
