import "../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, fireEvent, screen, waitFor } from "@testing-library/preact";
import { XLM } from "bumptip/core/deployments.ts";
import { InsufficientBalance, UserError } from "bumptip/core/user-error.ts";
import { busyOnce } from "../test/busy-once.ts";
import {
  button,
  heading,
  listPackages,
  openFundPage,
  openReview,
  PENDING,
  PENDING_KEY,
  sent,
  type,
} from "../test/fund-page.tsx";
import {
  ALICE,
  deferred,
  settle,
  stubWallet,
} from "../test/stubs.tsx";

test("a file becomes a split, a review, then a payment", async () => {
  openFundPage();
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
      token: XLM.contractId,
      payments: [
        { package: "express", amount: 5_0000000n },
        { package: "react", amount: 5_0000000n },
      ],
    },
  ]);
  await waitFor(() => assert.equal(localStorage.getItem(PENDING_KEY), null));
});

test("\"Pay other packages\" leads to an empty form, never back to the payment just made", async () => {
  openFundPage();
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
  fireEvent.click(button("Pay other packages"));
  await heading(/^Pay the npm packages/);
  assert.equal(screen.getByLabelText<HTMLTextAreaElement>("Your package.json").value, "");
  assert.ok(!screen.queryByRole("button", { name: /^Pay/ }));
  await listPackages();
  assert.ok(button("Review payment"));
  assert.equal(sent.length, 1);
});

test("\"Pay other packages\" shows the payment that another tab sent meanwhile", async () => {
  openFundPage();
  await openReview();
  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for 2 packages");
  await waitFor(() => assert.equal(localStorage.getItem(PENDING_KEY), null));
  const other = JSON.stringify({ ...PENDING, hash: "cd".repeat(32) });
  localStorage.setItem(PENDING_KEY, other);
  fireEvent.click(button("Pay other packages"));
  await heading("Your last payment");
  assert.ok(screen.getByText("7 XLM for left-pad."));
  assert.equal(localStorage.getItem(PENDING_KEY), other);
});

test("a package that npm does not have, or that is left out, gets nothing", async () => {
  openFundPage({}, { isPublic: async (name) => name !== "react" });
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

test("npm is asked again about a package when it is busy for a moment", async () => {
  openFundPage({}, { findPackage: busyOnce(async () => ({ authorPage: null })) });
  type("Your package.json", JSON.stringify({ dependencies: { a: "1" } }));
  fireEvent.click(button("List packages"));
  await screen.findByRole("heading", { name: "1 package to pay" }, { timeout: 4000 });
});

test("leaving out every package asks to keep one, and does not say that none can be paid", async () => {
  const page = openFundPage();
  await listPackages(JSON.stringify({ dependencies: { a: "1" } }));
  fireEvent.click(screen.getByRole("checkbox", { name: "a" }));
  await screen.findByText("Keep at least one package");
  assert.ok(!screen.queryByText("No package here can be paid"));
  fireEvent.click(screen.getByRole("checkbox", { name: "a" }));
  await waitFor(() => assert.ok(!screen.queryByText("Keep at least one package")));
  page.unmount();

  openFundPage({}, { isPublic: async () => false });
  await listPackages(JSON.stringify({ dependencies: { a: "1" } }));
  await screen.findByText("No package here can be paid");
  assert.ok(!screen.queryByText("Keep at least one package"));
});

test("the form says what stops a review", async () => {
  const { connect } = openFundPage({ tokenBalance: async () => 1n }, { wallet: null });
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

test("a share under 1 XLM is explained next to the amount, and can still be paid", async () => {
  openFundPage();
  await listPackages();
  const amount = screen.getByLabelText("Total to share equally");
  const help = () => document.getElementById(amount.getAttribute("aria-describedby")!)!.textContent!;
  const hint = /less than 1 XLM per package, an author without a Stellar account must create one/;
  const chooseToken = (value: string) =>
    fireEvent.change(screen.getByLabelText("Token"), { target: { value } });
  type("Total to share equally", "2");
  assert.equal(help(), "Testnet XLM, worth nothing.");
  type("Total to share equally", "1.9999998");
  assert.match(help(), hint);
  assert.ok(!screen.queryByRole("alert"));
  assert.equal(amount.getAttribute("aria-invalid"), "false");

  chooseToken("USDC");
  assert.match(help(), /needs a Stellar account with a trustline for USDC/);
  assert.doesNotMatch(help(), hint);
  chooseToken("XLM");

  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  fireEvent.click(button("Pay 1.9999998 XLM"));
  await heading("1.9999998 XLM set aside for 2 packages");
  assert.deepEqual(sent[0]!.payments.map((payment) => payment.amount), [9_999_999n, 9_999_999n]);
});

test("before a file is chosen, the page says that someone has to send the money", () => {
  openFundPage();
  assert.ok(screen.getByText(/After a public delay of 1 day, anyone can then send the money to that address\./));
});

test("an amount that leaves nothing for the fee is refused next to the amount, before any review", async () => {
  openFundPage({
    fundFee: async () => {
      throw new InsufficientBalance("This account can pay 9 XLM at most.");
    },
  });
  await listPackages();
  fireEvent.click(button("Review payment"));
  assert.equal((await screen.findByRole("alert")).textContent, "This account can pay 9 XLM at most.");
  const amount = screen.getByLabelText("Total to share equally");
  assert.equal(amount.getAttribute("aria-invalid"), "true");
  assert.equal(document.activeElement, amount);
  assert.ok(!screen.queryByRole("heading", { name: "Review your payment" }));
});

test("late npm answers do not mix with those of the next file", async () => {
  const late = deferred<boolean>();
  const next = deferred<boolean>();
  const asked: string[] = [];
  openFundPage({}, {
    isPublic: (name) => {
      asked.push(name);
      return name === "express" ? next.promise : late.promise;
    },
  });
  // One more than npm is asked about at once.
  const old = Array.from({ length: 9 }, (_, index) => `old-${index}`);
  type("Your package.json", JSON.stringify({ dependencies: Object.fromEntries(old.map((name) => [name, "1"])) }));
  fireEvent.click(button("List packages"));
  await settle();
  fireEvent.click(button("Change package.json"));
  type("Your package.json", JSON.stringify({ dependencies: { express: "1" } }));
  fireEvent.click(button("List packages"));

  late.resolve(true);
  await settle();
  assert.ok(screen.getByRole("heading", { name: "Looking up the packages on npm" }));
  assert.ok(!asked.includes("old-8"), "nobody needs this answer any more");
  next.resolve(true);
  await screen.findByRole("heading", { name: "1 package to pay" });
});

test("npm answers for a closed file do not empty the list of the next one", async () => {
  const late = deferred<boolean>();
  openFundPage({}, { isPublic: (name) => (name === "old" ? late.promise : Promise.resolve(true)) });
  type("Your package.json", JSON.stringify({ dependencies: { old: "1" } }));
  fireEvent.click(button("List packages"));
  await settle();
  fireEvent.click(button("Change package.json"));
  await listPackages();
  late.resolve(true);
  await settle();
  assert.ok(screen.getByRole("heading", { name: "2 packages to pay" }));
});

test("a package left out of one file is back in the next", async () => {
  openFundPage();
  await listPackages();
  fireEvent.click(screen.getByRole("checkbox", { name: "react" }));
  await screen.findByRole("heading", { name: "1 package to pay" });
  fireEvent.click(button("Change package.json"));
  await listPackages();
  assert.ok(screen.getByRole("heading", { name: "2 packages to pay" }));
});

test("one package can be paid without a file", async () => {
  openFundPage({}, { name: "left-pad" });
  await heading("Pay left-pad");
  await screen.findByRole("heading", { name: "1 package to pay" });
  assert.ok(!screen.queryByLabelText("Your package.json"));
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  fireEvent.click(button("Pay 10 XLM"));
  await heading("10 XLM set aside for left-pad");
  assert.deepEqual(sent.map(({ payments }) => payments), [[{ package: "left-pad", amount: 10_0000000n }]]);
});

test("a package that npm did not answer about is skipped, and can be asked about again", async () => {
  let fails = true;
  openFundPage({}, {
    isPublic: async (name) => {
      if (fails && name === "react") throw new UserError("npm did not answer.");
      return true;
    },
  });
  await listPackages();
  assert.ok(screen.getByRole("heading", { name: "1 package to pay" }));
  assert.match(screen.getByRole("region", { name: "2 skipped" }).textContent!, /reactnpm did not answer/);
  fails = false;
  fireEvent.click(button("Ask npm again"));
  await screen.findByRole("heading", { name: "2 packages to pay" });
});

test("a file over 1 MB is refused without being read", async () => {
  openFundPage();
  const file = new File(["{}"], "package.json");
  Object.defineProperty(file, "size", { value: 1024 * 1024 + 1 });
  file.text = () => assert.fail("the file was read");
  const input = screen.getByLabelText("package.json file");
  Object.defineProperty(input, "files", { value: [file] });
  fireEvent.change(input);
  assert.match((await screen.findByRole("alert")).textContent!, /^This file is over 1 MB/);
});

test("npm is asked about the first 300 packages only, and the others say so", async () => {
  const asked: string[] = [];
  openFundPage({}, {
    isPublic: async (name) => {
      asked.push(name);
      return false;
    },
  });
  const names = Array.from({ length: 302 }, (_, index) => `p${index}`);
  await listPackages(JSON.stringify({ dependencies: Object.fromEntries(names.map((name) => [name, "*"])) }));
  assert.deepEqual(asked, names.slice(0, 300));
  assert.equal(screen.getAllByText(/this page asks npm about 300 packages at most/).length, 2);
});
