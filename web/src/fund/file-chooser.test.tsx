import "../../test/dom.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fireEvent, screen, waitFor } from "@testing-library/preact";
import { button, openFundPage } from "../../test/fund-page.tsx";
import { settle } from "../../test/stubs.tsx";
import { REAL } from "../mode.ts";

const FILE_INPUT = "package.json file";
const textarea = () => screen.getByLabelText<HTMLTextAreaElement>("Your package.json");
const dropZone = () => screen.getByRole("region", { name: "Choose what to pay" });
const packageJson = (content: string) => new File([content], "package.json");

/** Gives a file to the hidden input, as the browser's own dialog does. */
function choose(file: File) {
  const input = screen.getByLabelText<HTMLInputElement>(FILE_INPUT);
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);
}

test("\"Use a sample\" lists the sample's packages, and says why others are skipped", async () => {
  openFundPage({}, {
    sample: REAL.sample,
    isPublic: async (name) => name !== "@bumptip-sample/private-ui",
  });
  fireEvent.click(button("Use a sample"));
  await screen.findByRole("heading", { name: "4 packages to pay" });
  for (const name of ["express", "react", "@babel/core", "typescript"]) {
    assert.ok(screen.getByRole("checkbox", { name }));
  }
  const skipped = screen.getByRole("region", { name: "3 skipped" });
  assert.match(skipped.textContent!, /private-uiNot public on npm/);
  assert.match(skipped.textContent!, /shared-configNot installed from npm/);
  assert.match(skipped.textContent!, /patched-parserNot installed from npm/);

  fireEvent.click(button("Change package.json"));
  assert.equal(textarea().value, REAL.sample);
});

for (const [how, give] of Object.entries({
  dropped: (file: File) => fireEvent.drop(dropZone(), { dataTransfer: { files: [file] } }),
  chosen: choose,
})) {
  test(`a file that is ${how} is read and listed`, async () => {
    openFundPage();
    give(packageJson('{ "dependencies": { "left-pad": "1" } }'));
    await screen.findByRole("heading", { name: "1 package to pay" });
    assert.ok(screen.getByRole("checkbox", { name: "left-pad" }));
  });

  test(`a file that is ${how} but cannot be read is shown, with the reason next to it`, async () => {
    openFundPage();
    give(packageJson("{ not JSON"));
    assert.ok(await screen.findByRole("alert"));
    assert.equal(textarea().value, "{ not JSON");
    assert.equal(textarea().getAttribute("aria-invalid"), "true");
    assert.ok(document.activeElement === textarea());

    fireEvent.input(textarea(), { target: { value: "{" } });
    await waitFor(() => assert.ok(!screen.queryByRole("alert")));
  });

  test(`a file that is ${how} but that the browser cannot open is reported`, async () => {
    openFundPage();
    const file = packageJson("{}");
    file.text = () => Promise.reject(new DOMException("Gone.", "NotFoundError"));
    give(file);
    const alert = await screen.findByRole("alert");
    assert.equal(alert.textContent, "This file could not be read. Choose it again or paste it.");
  });
}

test("the browser does not open what is dropped in place of the page", async () => {
  openFundPage();
  // `fireEvent` says whether the browser may still do what it does by default.
  assert.equal(fireEvent.dragOver(dropZone()), false);
  assert.equal(fireEvent.drop(dropZone(), { dataTransfer: { files: [] } }), false);
  await settle();
  assert.ok(!screen.queryByRole("alert"), "some text was dropped, not a file");
  assert.ok(textarea());
});

test("\"Choose a file\" opens the browser's dialog", (t) => {
  openFundPage();
  const open = t.mock.method(screen.getByLabelText<HTMLInputElement>(FILE_INPUT), "click", () => {});
  fireEvent.click(button("Choose a file"));
  assert.equal(open.mock.callCount(), 1);
});
