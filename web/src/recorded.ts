import recorded from "../../contracts/recorded-claim.json" with { type: "json" };
import { TOKENS } from "../../cli/src/core/deployments.ts";
import type { StandingClaim } from "../../cli/src/core/contract-values.ts";
import type { PackageEvent } from "../../cli/src/core/history.ts";

/**
 * TEST DATA: a claim that went through every step, on the test contract.
 *
 * Anyone can sign with the fake key, so another claim may stand by now. The
 * recording says what happened once, not what the contract holds.
 */
export const COMPLETE_CLAIM = recorded.package;

/** What was noted down about the example, for when servers have forgotten it. */
export interface Recording {
  claim: StandingClaim;
  /** Unix time in seconds. */
  recordedAt: number;
  /** Newest first. */
  events: PackageEvent[];
}

const RECORDING: Recording = {
  claim: recorded.claim,
  recordedAt: recorded.recordedAt,
  events: recorded.events.map(({ symbol, amount, ...event }) => {
    if (symbol === undefined || amount === undefined) return event as PackageEvent;
    const { contractId } = TOKENS.find((token) => token.symbol === symbol)!;
    return { ...event, token: contractId, amount: BigInt(amount) } as PackageEvent;
  }),
};

/** Returns the recording of a package on a contract, whatever claim stands there now, or null when there is none. */
export function findRecording(contractId: string, name: string): Recording | null {
  return contractId === recorded.contractId && name === recorded.package ? RECORDING : null;
}

/** Returns the recorded events that a list does not have: forgotten by servers, or pushed out by newer ones. */
export function findMissing(recording: Recording | null, listed: readonly PackageEvent[]): PackageEvent[] {
  const known = new Set(listed.map(({ hash }) => hash));
  return recording?.events.filter(({ hash }) => !known.has(hash)) ?? [];
}
