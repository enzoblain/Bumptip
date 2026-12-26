import "../../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test, type TestContext } from "node:test";
import { act, cleanup, fireEvent, screen } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { ALICE, BOB, deferred, renderPage, settle, stubWallet } from "../../test/stubs.tsx";
import { stubTestnet } from "../../test/testnet.ts";
import { installVarial } from "../../test/varial.ts";
import { XLM } from "../../../cli/src/core/deployments.ts";
import { formatAmount } from "../../../cli/src/core/format.ts";
import { ConnectionError } from "../../../cli/src/core/user-error.ts";
import type { Wallet } from "../wallet.ts";
import { useWallet } from "../wallet-context.ts";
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

test("the play money of a throwaway account is written as everywhere else", () => {
  renderPage(<WalletPanel />, null);
  assert.ok(screen.getByText(new RegExp(`with ${formatAmount(10_000_0000000n, XLM)} of play money`)));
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

test("by default, creates a funded throwaway account and warns about its key", async (t) => {
  const asked = stubTestnet(t, true, true);
  renderPage(<WalletPanel />, null);
  press("Create a throwaway account");
  await screen.findByText("Throwaway testnet account");
  assert.equal(asked.length, 1);
  assert.ok(screen.getByText(asked[0]!));
  assert.ok(screen.getByText(/If you reload or close the page, you lose the account/));
});

/** Presses the button and lets `SLOW_AFTER` pass. Returns the account that is late. */
async function startSlowCreation(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const account = deferred<Wallet>();
  renderPage(<WalletPanel createAccount={() => account.promise} />, null);
  await act(() => void press("Create a throwaway account"));
  await act(() => t.mock.timers.tick(4999));
  assert.equal(screen.getByRole("status").textContent, "");
  assert.ok(!screen.queryByRole("button", { name: "Cancel account creation" }));
  await act(() => t.mock.timers.tick(1));
  assert.match(screen.getByRole("status").textContent!, /slow to create the account.*more than a minute/);
  t.mock.timers.reset();
  return account;
}

test("a slow creation is explained, then ends as usual", async (t) => {
  const account = await startSlowCreation(t);
  account.resolve({ ...stubWallet(), kind: "throwaway" });
  await screen.findByText("Throwaway testnet account");
  assert.ok(!screen.queryByRole("button", { name: "Cancel account creation" }));
});

test("a creation that was cancelled connects nothing and shows no error when it ends", async (t) => {
  for (const end of ["resolve", "reject"] as const) {
    const account = await startSlowCreation(t);
    press("Cancel account creation");
    const create = await screen.findByRole("button", { name: "Create a throwaway account" });
    assert.ok(document.activeElement === create);
    if (end === "resolve") account.resolve({ ...stubWallet(), kind: "throwaway" });
    else account.reject(new ConnectionError("Friendbot did not fund the account"));
    await settle();
    assert.ok(button("Create a throwaway account"));
    assert.ok(!screen.queryByRole("alert"));
    assert.equal(screen.getByRole("status").textContent, "");
    cleanup();
  }
});

test("Varial can be chosen while an account is created, and stays when that account comes", async (t) => {
  t.after(installVarial(ALICE));
  const account = await startSlowCreation(t);
  press("Connect Varial");
  await screen.findByText("Varial, on testnet");
  account.resolve({ ...stubWallet(BOB), kind: "throwaway" });
  await settle();
  assert.ok(screen.getByText("Varial, on testnet"));
  assert.ok(screen.getByText(ALICE));
});

test("an account that comes after its page was left is not connected", async () => {
  const account = deferred<Wallet>();
  function Site() {
    const [isOpen, setOpen] = useState(true);
    const { wallet } = useWallet();
    if (!isOpen) return <p>{wallet ? "connected" : "no account"}</p>;
    return (
      <>
        <WalletPanel createAccount={() => account.promise} />
        <button type="button" onClick={() => setOpen(false)}>
          Leave
        </button>
      </>
    );
  }
  renderPage(<Site />, null);
  press("Create a throwaway account");
  press("Leave");
  await screen.findByText("no account");
  account.resolve({ ...stubWallet(), kind: "throwaway" });
  await settle();
  assert.ok(screen.getByText("no account"));
});
