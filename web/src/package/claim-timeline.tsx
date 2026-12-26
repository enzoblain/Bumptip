import type { ComponentChildren } from "preact";
import { formatDuration } from "../../../cli/src/core/format.ts";
import type { History } from "../../../cli/src/core/history.ts";
import type { StepState, Timeline } from "../claim-status.ts";
import { TransactionLink } from "../components/links.tsx";
import { inWords, Time } from "../components/time.tsx";
import type { Mode } from "../mode.ts";
import type { Loaded } from "../use-load.ts";

const STATE_NAMES: Record<StepState, string> = {
  done: "Done",
  current: "Now",
  upcoming: "Later",
};

/** The four steps from a publication to a payment, and which one is under way. */
export function ClaimTimeline({
  name,
  mode: { testData, deployment },
  now,
  timeline: { published, submitted, delay, paid },
  history,
}: {
  name: string;
  mode: Mode;
  now: number;
  timeline: Timeline;
  history: Loaded<History>;
}) {
  const oldest = history.data && <Time seconds={history.data.since} />;
  return (
    <ol class="timeline">
      <Step state={published.state} title="Published">
        {published.state === "done"
          ? testData
            ? "A version whose number holds this address was published, in a fake registry."
            : "Whoever controls the npm account published a version whose number holds this address."
          : `Waiting for the author of ${name} to publish a version whose number is their address.`}
      </Step>
      <Step state={submitted.state} title="Submitted">
        {submitted.time === undefined ? (
          "Anyone brings the signature to the contract, which checks it."
        ) : (
          <>
            The contract accepted {testData ? "the fake registry's" : "npm's"} signature on{" "}
            <Time seconds={submitted.time} />.{" "}
            {submitted.hash ? (
              <TransactionLink hash={submitted.hash} />
            ) : history.data ? (
              <>Its transaction is no longer listed: servers only keep events since {oldest}.</>
            ) : null}
          </>
        )}
      </Step>
      <Step state={delay.state} title="Public delay">
        {delay.ends === undefined ? (
          `Lasts ${inWords(deployment.claimDelay)}. Payers can take their money back meanwhile.`
        ) : delay.state === "current" ? (
          <>
            {formatDuration(delay.ends - now)} left, until <Time seconds={delay.ends} />. Payers can
            take their money back meanwhile.
          </>
        ) : (
          <>
            Over since <Time seconds={delay.ends} />.
          </>
        )}
      </Step>
      <Step state={paid.state} title="Paid">
        {paid.outcome === undefined && "After the delay, anyone can send the money to the claimed address."}
        {paid.outcome === "ready" && "The money is ready: anyone can send it to the claimed address, below."}
        {paid.outcome === "paid" && "The money was sent to the claimed address."}
        {paid.outcome === "nothing" && "Nothing to send: no money has been paid out since this claim."}
        {paid.outcome === "forgotten" && (
          <>
            Nothing waits now. Whether money was sent before cannot be told here: servers only keep
            events since {oldest}.
          </>
        )}
        {paid.outcome === "unread" &&
          (history.loading ? "Looking for payments…" : "Nothing waits now. Past payments could not be read.")}
        {paid.outcome === "ready" && paid.hashes.length > 0 && " Already sent before, for this claim:"}
        {paid.hashes.map((hash, index) => (
          <>
            {" "}
            <TransactionLink hash={hash}>
              {paid.hashes.length > 1
                ? `View payment ${paid.hashes.length - index}`
                : paid.outcome === "ready"
                  ? "View past payment"
                  : "View transaction"}
            </TransactionLink>
          </>
        ))}
      </Step>
    </ol>
  );
}

function Step({
  state,
  title,
  children,
}: {
  state: StepState;
  title: string;
  children: ComponentChildren;
}) {
  return (
    <li class={state} aria-current={state === "current" ? "step" : undefined}>
      <h3>
        {title} <span class="step-state">{STATE_NAMES[state]}</span>
      </h3>
      <p>{children}</p>
    </li>
  );
}
