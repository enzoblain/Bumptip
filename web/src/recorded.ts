import recorded from "../../contracts/recorded-claim.json" with { type: "json" };
import { TOKENS } from "../../cli/src/core/deployments.ts";
import type { StandingClaim } from "../../cli/src/core/contract-values.ts";
import type { PackageEvent } from "../../cli/src/core/history.ts";

/**
 * TEST DATA: a claim that went through every step, on the test contract.
 *
 * Anyone can sign with the fake key, but its number is the largest the
 * contract accepts: nobody can replace it. All that others can do is pay the
 * package and send that money to the same address.
 */
export const COMPLETE_CLAIM = recorded.package;

/** What was noted down about the example, for when servers have forgotten it. */
export interface Recording {
  /** Unix time in seconds. */
  recordedAt: number;
  /** Newest first. */
  events: PackageEvent[];
}

const RECORDING: Recording = {
  recordedAt: recorded.recordedAt,
  events: recorded.events.map(({ symbol, amount, ...event }) => {
    if (symbol === undefined || amount === undefined) return event as PackageEvent;
    const { contractId } = TOKENS.find((token) => token.symbol === symbol)!;
    return { ...event, token: contractId, amount: BigInt(amount) } as PackageEvent;
  }),
};

/**
 * Returns the recording of a package, or null when there is none or when the
 * contract does not hold the recorded claim: it would tell another story.
 */
export function findRecording(
  contractId: string,
  name: string,
  claim: StandingClaim | null,
): Recording | null {
  const isRecorded =
    contractId === recorded.contractId &&
    name === recorded.package &&
    claim?.sequence === recorded.claim.sequence &&
    claim.payout === recorded.claim.payout &&
    claim.releaseAt === recorded.claim.releaseAt;
  return isRecorded ? RECORDING : null;
}

/** Returns the recorded events that a list does not have: forgotten by servers, or pushed out by newer ones. */
export function findMissing(recording: Recording | null, listed: readonly PackageEvent[]): PackageEvent[] {
  const known = new Set(listed.map(({ hash }) => hash));
  return recording?.events.filter(({ hash }) => !known.has(hash)) ?? [];
}
