import "../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { stubEscrow, stubMode } from "../test/stubs.tsx";
import { FindPage } from "./find-page.tsx";

const field = () => screen.getByLabelText<HTMLInputElement>("Package name");
const search = (name: string) => {
  fireEvent.input(field(), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Show package" }));
};
const openPage = (testData = false) =>
  render(<FindPage mode={stubMode(stubEscrow(), { testData })} />);

afterEach(() => {
  cleanup();
  location.hash = "";
});

test("a name leads to its page, spaces around it left out", () => {
  openPage();
  search("  @babel/core ");
  assert.equal(location.hash, "#/package/%40babel%2Fcore");
});

test("a name npm does not allow leads nowhere, and the error goes once it is edited", () => {
  openPage();
  search("Not a name");
  assert.equal(location.hash, "");
  assert.match(screen.getByRole("alert").textContent!, /^Enter a package name as npm writes it/);
  assert.equal(field().getAttribute("aria-invalid"), "true");
  assert.equal(document.activeElement, field());

  fireEvent.input(field(), { target: { value: "express" } });
  assert.ok(!screen.queryByRole("alert"));
  assert.equal(field().getAttribute("aria-invalid"), "false");
});

test("test data stays in test data, with its example ready", () => {
  openPage(true);
  assert.equal(field().value, "bumptip-example");
  fireEvent.click(screen.getByRole("button", { name: "Show package" }));
  assert.equal(location.hash, "#/test-data/package/bumptip-example");
});
