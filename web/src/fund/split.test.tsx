import { visibleText } from "../../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, render } from "@testing-library/preact";
import { XLM } from "../../../cli/src/core/deployments.ts";
import { splitAmount } from "../payment.ts";
import { Rounding } from "./split.tsx";

/** What is said about an amount shared between three packages. */
function rounding(amount: bigint): string {
  const { container } = render(<Rounding split={splitAmount(amount, ["a", "b", "c"], XLM)} token={XLM} />);
  const text = visibleText(container);
  cleanup();
  return text;
}

afterEach(cleanup);

test("says which packages get more when the amount does not divide", () => {
  assert.equal(rounding(9n), "");
  assert.equal(
    rounding(10n),
    "The amount does not divide exactly, so the first package gets 0.0000001 XLM more. The total is exact.",
  );
  assert.equal(
    rounding(11n),
    "The amount does not divide exactly, so the first 2 packages get 0.0000001 XLM more each. The total is exact.",
  );
});
