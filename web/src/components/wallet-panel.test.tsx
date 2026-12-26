import "../../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test, type TestContext } from "node:test";
import { cleanup, fireEvent, screen } from "@testing-library/preact";
import { ALICE, deferred, renderPage } from "../../test/stubs.tsx";
import { installVarial } from "../../test/varial.ts";
import { WalletPanel } from "./wallet-panel.tsx";

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));

/** Has friendbot, the only server this panel asks, answer with a status. */
function stubFriendbot(t: TestContext, answer: () => Promise<Response>) {
  return t.mock.method(globalThis, "fetch", answer).mock;
}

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

test("a throwaway account is created once, and discarded only after a confirmation", async (t) => {
  const friendbot = deferred<Response>();
  const asked = stubFriendbot(t, () => friendbot.promise);
  renderPage(<WalletPanel />, null);
  press("Create a throwaway account");
  fireEvent.click(await screen.findByRole("button", { name: "Creating the account…" }));
  friendbot.resolve(new Response("{}"));
  await screen.findByText("Throwaway testnet account");
  assert.equal(asked.callCount(), 1);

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

test("an account that friendbot did not fund is not connected", async (t) => {
  stubFriendbot(t, async () => new Response(null, { status: 500 }));
  renderPage(<WalletPanel />, null);
  press("Create a throwaway account");
  assert.match((await screen.findByRole("alert")).textContent!, /did not fund the account/);
  assert.ok(button("Create a throwaway account"));
});
