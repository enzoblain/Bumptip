import "../../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, fireEvent, screen } from "@testing-library/preact";
import { ALICE, deferred, renderPage, stubWallet } from "../../test/stubs.tsx";
import { installVarial } from "../../test/varial.ts";
import { ConnectionError } from "../../../cli/src/core/user-error.ts";
import type { Wallet } from "../wallet.ts";
import { WalletPanel } from "./wallet-panel.tsx";

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));

afterEach(cleanup);

test("Varial shares its account, which can be disconnected", async (t) => {
  t.after(installVarial(ALICE));
  renderPage(<WalletPanel />, null);
  press("Connect Varial");
  await screen.findByText("Varial, on testnet");
  assert.ok(screen.getByText(ALICE));
  // The button that was pressed is gone: the focus must not go back to the top of the page.
  assert.ok(document.activeElement!.contains(screen.getByText(ALICE)));
  press("Disconnect account");
  assert.ok(await screen.findByRole("button", { name: "Connect Varial" }));
});

test("an account that is not shared is an error, and can be asked for again", async (t) => {
  let remove = installVarial(null);
  t.after(() => remove());
  renderPage(<WalletPanel />, null);
  press("Connect Varial");
  assert.match((await screen.findByRole("alert")).textContent!, /Varial did not share an account/);
  remove();
  remove = installVarial(ALICE);
  press("Connect Varial");
  await screen.findByText("Varial, on testnet");
});

test("Varial on another network is refused", async (t) => {
  t.after(installVarial(ALICE, "Public Global Stellar Network ; September 2015"));
  renderPage(<WalletPanel />, null);
  press("Connect Varial");
  assert.match((await screen.findByRole("alert")).textContent!, /Varial is not on testnet/);
  assert.ok(!screen.queryByText(ALICE));
});

test("a throwaway account is created once, and discarded only after a confirmation", async () => {
  const account = deferred<Wallet>();
  let asked = 0;
  const create = () => {
    asked++;
    return account.promise;
  };
  renderPage(<WalletPanel createAccount={create} />, null);
  press("Create a throwaway account");
  fireEvent.click(await screen.findByRole("button", { name: "Creating the account…" }));
  account.resolve({ ...stubWallet(), kind: "throwaway" });
  await screen.findByText("Throwaway testnet account");
  assert.equal(asked, 1);

  press("Discard account");
  const dialog = screen.getByRole<HTMLDialogElement>("dialog");
  assert.ok(dialog.open);
  press("Keep account");
  assert.ok(!dialog.open);
  assert.ok(screen.getByText("Throwaway testnet account"));

  press("Discard account");
  fireEvent.click(dialog.querySelector(".danger")!);
  assert.ok(await screen.findByRole("button", { name: "Create a throwaway account" }));
});

test("an account that friendbot did not fund is not connected", async () => {
  const create = async () => Promise.reject(new ConnectionError("Friendbot did not fund the account"));
  renderPage(<WalletPanel createAccount={create} />, null);
  press("Create a throwaway account");
  assert.match((await screen.findByRole("alert")).textContent!, /did not fund the account/);
  assert.ok(button("Create a throwaway account"));
});
