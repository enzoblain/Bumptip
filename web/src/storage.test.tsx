import "../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanup, fireEvent, screen } from "@testing-library/preact";
import { button, heading, listPackages, openFundPage, type } from "../test/fund-page.tsx";
import { settle } from "../test/stubs.tsx";

const TEXT = '{ "dependencies": { "left-pad": "1" } }';
const FILE = "Your package.json";
const AMOUNT = "Total to share equally";
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;

/** Fills the form in, then closes the page once it had the time to store it. */
async function fillInAndLeave() {
  await listPackages(TEXT);
  type(AMOUNT, "12.5");
  fireEvent.change(screen.getByLabelText("Token"), { target: { value: "USDC" } });
  await settle();
  cleanup();
}

test("a reload keeps the file, the amount and the token", async () => {
  openFundPage();
  await fillInAndLeave();
  openFundPage();
  assert.equal(value(FILE), TEXT);
  fireEvent.click(button("List packages"));
  await screen.findByRole("heading", { name: "1 package to pay" });
  assert.equal(value(AMOUNT), "12.5");
  assert.equal(value("Token"), "USDC");
});

test("a draft of test data is not shown among real ones", async () => {
  openFundPage({}, { testData: true });
  await fillInAndLeave();
  openFundPage();
  assert.equal(value(FILE), "");
  cleanup();
  openFundPage({}, { testData: true });
  assert.equal(value(FILE), TEXT);
});

test("paying one package does not change the draft", async () => {
  openFundPage();
  await fillInAndLeave();
  openFundPage({}, { name: "express" });
  await screen.findByRole("heading", { name: "1 package to pay" });
  type(AMOUNT, "3");
  await settle();
  cleanup();
  openFundPage();
  await listPackages(TEXT);
  assert.equal(value(AMOUNT), "12.5");
});

test("a draft that cannot be read, or a blocked storage, leaves an empty form that works", async (t) => {
  sessionStorage.setItem("bumptip:draft", "{");
  openFundPage();
  assert.equal(value(FILE), "");
  cleanup();

  const storage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")!;
  t.after(() => Object.defineProperty(globalThis, "sessionStorage", storage));
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get: () => {
      throw new Error("The operation is insecure.");
    },
  });
  openFundPage();
  await listPackages(TEXT);
  fireEvent.click(button("Review payment"));
  await heading("Review your payment");
  Object.defineProperty(globalThis, "sessionStorage", storage);
});
