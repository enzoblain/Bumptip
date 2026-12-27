import "../../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, render, screen } from "@testing-library/preact";
import { stubEscrow, stubMode } from "../../test/stubs.tsx";
import { AuthorHelp } from "./author-help.tsx";

afterEach(cleanup);

test("the author's commands use the contract that the page shows", () => {
  render(<AuthorHelp name="express" mode={stubMode(stubEscrow())} />);
  assert.ok(screen.getByText("npx --no bumptip claim express --to <your G address>"));
  assert.ok(screen.getByText("npx --no bumptip claim express"));
  assert.ok(screen.getByText(/^npm accepted and signed such a version of our own package/));
  cleanup();

  render(<AuthorHelp name="express" mode={stubMode(stubEscrow(), { testData: true })} />);
  assert.ok(screen.getByText("npx --no bumptip claim express --to <your G address> --test-data"));
  assert.ok(screen.getByText("npx --no bumptip claim express --test-data"));
  // Its registry is fake: npm has no say in it.
  assert.ok(!screen.queryByText(/^npm accepted/));
});
