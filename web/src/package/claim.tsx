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
      {claim ? (
        <StandingClaimSummary claim={claim} recording={recording} />
      ) : (
        <p>Nobody has claimed this package yet.</p>
      )}
      {unsubmitted && <Unsubmitted name={name} claim={unsubmitted} />}
      <ClaimTimeline
        name={name}
        mode={mode}
        now={now}
        // A recorded claim is finished: what others paid since then does not reopen it.
        timeline={describeClaim({
          claim,
          waiting: waiting && !recording,
          now,
          claimDelay: mode.deployment.claimDelay,
          history: recording ? { since: 0, events: recording.events } : (history.data ?? null),
        })}
        history={history}
      />
    </section>
  );
}

function StandingClaimSummary({
  claim,
  recording,
}: {
  claim: StandingClaim;
  recording: Recording | null;
}) {
  return (
    <>
      <dl class="summary">
        <dt>Pays</dt>
        <dd>
          <FullAddress address={claim.payout} />
        </dd>
        <dt>Number</dt>
        <dd>{claim.sequence}</dd>
      </dl>
      {recording ? (
        <p>
          This is an example, recorded on <Time seconds={recording.recordedAt} />: its steps stay
          here once Stellar servers have forgotten them, and its transactions stay in the explorer.
          Its number is the largest the contract accepts, so nobody can replace this claim.
        </p>
      ) : (
        <p>
          New payments follow this claim until a larger number replaces it. If the npm account was
          stolen, that may never happen: check with the author that this address is theirs before you
          pay.
        </p>
      )}
    </>
  );
}

/** A claim published on npm that the contract does not know: how to submit it, or why not to. */
function Unsubmitted({ name, claim }: { name: string; claim: UnsubmittedClaim }) {
  return (
    <Notice
      tone={claim.signed ? "info" : "warning"}
      title={
        claim.signed
          ? "A newer claim is published and not submitted yet"
          : "A newer claim is published, but the contract would refuse it"
      }
    >
      <p>
        Claim {claim.sequence} pays <FullAddress address={claim.address} />.
      </p>
      {claim.signed ? (
        <>
          <p>Its npm signature matches the contract's key. Anyone can submit it:</p>
          <Command text={bumptipCommand("claim", name)} />
        </>
      ) : (
        <p>Its signature does not match the npm key the contract trusts.</p>
      )}
    </Notice>
  );
}
