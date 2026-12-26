import "../../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { Command } from "./command.tsx";

const TEXT = "npx --no bumptip claim express";

/** Replaces the browser's clipboard, then presses the button. */
function copy(writeText: (text: string) => Promise<void>) {
  Object.assign(navigator, { clipboard: { writeText } });
  render(<Command text={TEXT} />);
  assert.equal(screen.getByRole("status").textContent, "");
  fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
}

afterEach(cleanup);

test("the button copies the command that is shown, and says so", async () => {
  const copied: string[] = [];
  copy(async (text) => void copied.push(text));
  await screen.findByText("Copied");
  assert.ok(screen.getByText(TEXT));
  assert.deepEqual(copied, [TEXT]);
});

test("a browser that refuses to copy is not taken for a copy", async () => {
  copy(() => Promise.reject(new Error("NotAllowedError")));
  await screen.findByText(/^The browser refused/);
  assert.ok(!screen.queryByText("Copied"));
});
