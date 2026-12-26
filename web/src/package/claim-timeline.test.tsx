import { visibleText } from "../../test/dom.ts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, render, screen } from "@testing-library/preact";
import type { History } from "../../../cli/src/core/history.ts";
import { HASH, LEDGER_TIME, stubEscrow, stubMode } from "../../test/stubs.tsx";
import type { Timeline } from "../claim-status.ts";
import type { Loaded } from "../use-load.ts";
import { ClaimTimeline } from "./claim-timeline.tsx";

const READ: Loaded<History> = {
  data: { since: LEDGER_TIME - 86_400, events: [] },
  loading: false,
  reload() {},
};
const LOADING: Loaded<History> = { loading: true, reload() {} };
const UNREAD: Loaded<History> = { error: "The server gave no answer.", loading: false, reload() {} };
const SINCE = `<${LEDGER_TIME - 86_400}>`;
const LINK = "(opens in a new tab)";
/** A package that nobody claimed. */
const UNCLAIMED: Timeline = {
  published: { state: "current" },
  submitted: { state: "upcoming" },
  delay: { state: "upcoming" },
  paid: { state: "upcoming", hashes: [] },
};

/** Reads what each step says, without its title. */
function steps(timeline: Partial<Timeline>, { history = READ, testData = false } = {}): string[] {
  render(
    <ClaimTimeline
      name="express"
      mode={stubMode(stubEscrow(), { testData })}
      now={LEDGER_TIME}
      timeline={{ ...UNCLAIMED, ...timeline }}
      history={history}
    />,
  );
  const texts = screen.getAllByRole("listitem").map((step) => visibleText(step.querySelector("p")!));
  cleanup();
  return texts;
}

afterEach(cleanup);

test("the steps of an unclaimed package say what each one waits for", () => {
  assert.deepEqual(steps({}), [
    "Waiting for the author of express to publish a version whose number is their address.",
    "Anyone brings the signature to the contract, which checks it.",
    "Lasts 1 day. Payers can take their money back meanwhile.",
    "After the delay, anyone can send the money to the claimed address.",
  ]);
});

test("a publication on npm is not confused with one of the fake registry", () => {
  const published = { state: "done" } as const;
  assert.equal(
    steps({ published })[0],
    "Whoever controls the npm account published a version whose number holds this address.",
  );
  assert.equal(
    steps({ published }, { testData: true })[0],
    "A version whose number holds this address was published, in a fake registry.",
  );
});

test("a claim that was submitted links to its transaction, or says why it cannot", () => {
  const submitted = { state: "done", time: LEDGER_TIME - 60 } as const;
  const accepted = `The contract accepted npm's signature on <${LEDGER_TIME - 60}>.`;
  assert.equal(steps({ submitted: { ...submitted, hash: HASH } })[1], `${accepted} View transaction ${LINK}`);
  assert.equal(
    steps({ submitted })[1],
    `${accepted} Its transaction is no longer listed: servers only keep events since ${SINCE}.`,
  );
  assert.equal(steps({ submitted }, { history: UNREAD })[1], accepted);
  assert.match(steps({ submitted }, { testData: true })[1]!, /^The contract accepted the fake registry's signature/);
});

test("the public delay says how long it lasts, then when it ended", () => {
  const ends = LEDGER_TIME + 3600;
  assert.equal(
    steps({ delay: { state: "current", ends } })[2],
    `1 h left, until <${ends}>. Payers can take their money back meanwhile.`,
  );
  assert.equal(steps({ delay: { state: "done", ends: 1 } })[2], "Over since <1>.");
});

test("the last step tells money that waits, that left, that never came and that nobody can tell about", () => {
  const paid = (outcome: Timeline["paid"]["outcome"], hashes: string[] = [], history = READ) =>
    steps({ paid: { state: "current", outcome, hashes } }, { history })[3];
  const ready = "The money is ready: anyone can send it to the claimed address, below.";
  const two = `View payment 2 ${LINK} View payment 1 ${LINK}`;
  assert.equal(paid("ready"), ready);
  assert.equal(paid("ready", [HASH]), `${ready} Already sent before, for this claim: View past payment ${LINK}`);
  assert.equal(paid("ready", [HASH, HASH]), `${ready} Already sent before, for this claim: ${two}`);
  assert.equal(paid("paid", [HASH]), `The money was sent to the claimed address. View transaction ${LINK}`);
  assert.equal(paid("paid", [HASH, HASH]), `The money was sent to the claimed address. ${two}`);
  assert.equal(paid("nothing"), "Nothing to send: no money has been paid out since this claim.");
  assert.equal(
    paid("forgotten"),
    `Nothing waits now. Whether money was sent before cannot be told here: servers only keep events since ${SINCE}.`,
  );
  assert.equal(paid("unread", [], LOADING), "Looking for payments…");
  assert.equal(paid("unread", [], UNREAD), "Nothing waits now. Past payments could not be read.");
});
