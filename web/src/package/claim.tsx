import { describeAccepted, isStanding } from "../../../cli/src/core/claim-rule.ts";
import type { StandingClaim } from "../../../cli/src/core/contract-values.ts";
import { bumptipCommand } from "../../../cli/src/core/format.ts";
import type { History } from "../../../cli/src/core/history.ts";
import { describeClaim } from "../claim-status.ts";
import { Command } from "../components/command.tsx";
import { FullAddress } from "../components/links.tsx";
import { Notice } from "../components/notice.tsx";
import { Time } from "../components/time.tsx";
import type { Loaded } from "../hooks.ts";
import type { Mode } from "../mode.ts";
import type { Recording } from "../recorded.ts";
import { ClaimTimeline } from "./claim-timeline.tsx";
import type { UnsubmittedClaim } from "./use-package.ts";

/** Shows who collects the package's money, and how far they are. */
export function Claim({
  name,
  mode,
  claim,
  unsubmitted,
  waiting,
  now,
  history,
  recording,
}: {
  name: string;
  mode: Mode;
  claim: StandingClaim | null;
  unsubmitted: UnsubmittedClaim | null;
  /** Whether money waits. */
  waiting: boolean;
  now: number;
  history: Loaded<History>;
  recording: Recording | null;
}) {
  return (
    <section aria-labelledby="claim-title">
      <h2 id="claim-title">Claim</h2>
      {recording ? (
        <RecordedClaim recording={recording} standing={claim} />
      ) : claim ? (
        <>
          <ClaimSummary claim={claim} />
          <p>
            New payments follow this claim until one with a larger number replaces it. If the npm
            account was stolen, this address can be the thief's: check with the author that it is
            theirs before you pay.
          </p>
        </>
      ) : (
        <p>Nobody has claimed this package yet.</p>
      )}
      {unsubmitted && <Unsubmitted name={name} claim={unsubmitted} standing={claim} />}
      <ClaimTimeline
        name={name}
        mode={mode}
        now={now}
        timeline={describeClaim({
          claimDelay: mode.deployment.claimDelay,
          // A recorded claim is finished: what others did since then does not change its steps.
          ...(recording
            ? {
                claim: recording.claim,
                waiting: false,
                now: recording.recordedAt,
                history: { since: 0, events: recording.events },
              }
            : { claim, waiting, now, history: history.data ?? null }),
        })}
        history={history}
      />
    </section>
  );
}

function ClaimSummary({ claim }: { claim: StandingClaim }) {
  return (
    <dl class="summary">
      <dt>Pays</dt>
      <dd>
        <FullAddress address={claim.payout} />
      </dd>
      <dt>Number</dt>
      <dd>{claim.sequence}</dd>
    </dl>
  );
}

/** Shows the example as it went, and what the contract holds now: anyone can sign another claim with the fake key. */
function RecordedClaim({
  recording: { claim, recordedAt },
  standing,
}: {
  recording: Recording;
  standing: StandingClaim | null;
}) {
  return (
    <>
      <p>
        This is an example, recorded on <Time seconds={recordedAt} />. The claim and the steps below
        are what happened then, and their transactions stay in the explorer. Anyone can sign with
        the fake key, so another claim can stand today.
      </p>
      <ClaimSummary claim={claim} />
      <p>
        {standing === null ? (
          "Now, the contract holds no claim for this package."
        ) : isStanding({ sequence: claim.sequence, address: claim.payout }, standing) ? (
          "Now, this claim still stands."
        ) : (
          <>
            Now, another claim stands: number {standing.sequence}, which pays{" "}
            <FullAddress address={standing.payout} />.
          </>
        )}
      </p>
    </>
  );
}

/** A claim published on npm that the contract does not have: how to submit it, or why not to. */
function Unsubmitted({
  name,
  claim,
  standing,
}: {
  name: string;
  claim: UnsubmittedClaim;
  standing: StandingClaim | null;
}) {
  const accepted = claim.signed && claim.placement === "accepted";
  return (
    <Notice
      tone={accepted ? "info" : "warning"}
      title={
        accepted
          ? "A newer claim is published and not submitted yet"
          : "A newer claim is published, but the contract would refuse it"
      }
    >
      <p>
        Claim {claim.sequence} pays <FullAddress address={claim.address} />.
      </p>
      {accepted ? (
        <>
          <p>
            Its npm signature matches the contract's key. Anyone can submit it
            {standing && standing.payout !== claim.address
              ? ", and new payments would then go to this address instead of the one above. Check with the author which one is theirs:"
              : ":"}
          </p>
          <Command text={bumptipCommand("claim", `${name}@${claim.version}`)} />
        </>
      ) : claim.signed ? (
        <p>
          Its number is too large: for this package, the contract only accepts numbers{" "}
          {describeAccepted(standing)} now.
        </p>
      ) : (
        <p>Its signature does not match the npm key the contract trusts.</p>
      )}
    </Notice>
  );
}
