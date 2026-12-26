import "../../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, fireEvent, screen } from "@testing-library/preact";
import { TOKENS } from "../../../cli/src/core/deployments.ts";
import { ConnectionError } from "../../../cli/src/core/user-error.ts";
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
  settle,
  type,
} from "../../test/fund-page.tsx";
import { BOB, deferred, SIGNED, stubWallet } from "../../test/stubs.tsx";

const USDC = TOKENS.find(({ symbol }) => symbol === "USDC")!;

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
