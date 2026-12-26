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
  return (
    <ol class="timeline">
      <Step state={published.state} title="Published">
        <Published name={name} testData={testData} done={published.state === "done"} />
      </Step>
      <Step state={submitted.state} title="Submitted">
        <Submitted step={submitted} testData={testData} history={history} />
      </Step>
      <Step state={delay.state} title="Public delay">
        <Delay step={delay} claimDelay={deployment.claimDelay} now={now} />
      </Step>
      <Step state={paid.state} title="Paid">
        <Paid outcome={paid.outcome} history={history} />
        <PaymentLinks paid={paid} />
      </Step>
    </ol>
  );
}

function Published({ name, testData, done }: { name: string; testData: boolean; done: boolean }) {
  if (!done) {
    return <>Waiting for the author of {name} to publish a version whose number is their address.</>;
  }
  if (testData) return <>A version whose number holds this address was published, in a fake registry.</>;
  return <>Whoever controls the npm account published a version whose number holds this address.</>;
}

function Submitted({
  step: { time, hash },
  testData,
  history,
}: {
  step: Timeline["submitted"];
  testData: boolean;
  history: Loaded<History>;
}) {
  if (time === undefined) return <>Anyone brings the signature to the contract, which checks it.</>;
  return (
    <>
      The contract accepted {testData ? "the fake registry's" : "npm's"} signature on{" "}
      <Time seconds={time} />. {hash && <TransactionLink hash={hash} />}
      {!hash && history.data && (
        <>
          Its transaction is no longer listed: servers only keep events since{" "}
          <Time seconds={history.data.since} />.
        </>
      )}
    </>
  );
}

function Delay({
  step: { state, ends },
  claimDelay,
  now,
}: {
  step: Timeline["delay"];
  claimDelay: number;
  now: number;
}) {
  if (ends === undefined) {
    return <>Lasts {inWords(claimDelay)}. Payers can take their money back meanwhile.</>;
  }
  if (state === "current") {
    return (
      <>
        {formatDuration(ends - now)} left, until <Time seconds={ends} />. Payers can take their money
        back meanwhile.
      </>
    );
  }
  return (
    <>
      Over since <Time seconds={ends} />.
    </>
  );
}

function Paid({ outcome, history }: { outcome: Timeline["paid"]["outcome"]; history: Loaded<History> }) {
  switch (outcome) {
    case undefined:
      return <>After the delay, anyone can send the money to the claimed address.</>;
    case "ready":
      return <>The money is ready: anyone can send it to the claimed address, below.</>;
    case "paid":
      return <>The money was sent to the claimed address.</>;
    case "nothing":
      return <>Nothing to send: no money has been paid out since this claim.</>;
    case "forgotten":
      return (
        <>
          Nothing waits now. Whether money was sent before cannot be told here: servers only keep
          events since {history.data && <Time seconds={history.data.since} />}.
        </>
      );
    case "unread":
      return <>{history.loading ? "Looking for payments…" : "Nothing waits now. Past payments could not be read."}</>;
  }
}

/** Links to the payments made under this claim, the latest first. */
function PaymentLinks({ paid: { outcome, hashes } }: { paid: Timeline["paid"] }) {
  const onlyLink = outcome === "ready" ? "View past payment" : "View transaction";
  return (
    <>
      {outcome === "ready" && hashes.length > 0 && " Already sent before, for this claim:"}
      {hashes.map((hash, index) => (
        <>
          {" "}
          <TransactionLink hash={hash}>
            {hashes.length > 1 ? `View payment ${hashes.length - index}` : onlyLink}
          </TransactionLink>
        </>
      ))}
    </>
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
