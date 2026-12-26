/** Which claim numbers the contract accepts. See "Claim numbers" in docs/contract.md. */
import type { Claim } from "./claim-version.ts";
import type { StandingClaim } from "./contract-values.ts";
import type { PublishedClaim } from "./registry.ts";

/** `MAX_CLAIM_STEP` of soroban/src/limits.rs: how far above the standing claim the next one can be. */
export const MAX_CLAIM_STEP = 100;

/** The numbers that the contract accepts now, bounds included. */
export function acceptedNumbers(standing: StandingClaim | null): { first: number; last: number } {
  return {
    first: standing ? standing.sequence + 1 : 0,
    last: Math.min((standing?.sequence ?? 0) + MAX_CLAIM_STEP, Number.MAX_SAFE_INTEGER),
  };
}

/** Says which numbers the contract accepts now, such as `from 3 to 102`. */
export function describeAccepted(standing: StandingClaim | null): string {
  const { first, last } = acceptedNumbers(standing);
  return `from ${first} to ${last}`;
}

/** `stale`: the standing claim or an older one. `out-of-reach`: too far above it for now. */
export type Placement = "accepted" | "stale" | "out-of-reach";

/** Tells what the contract does with a number while `standing` is the package's claim. */
export function placeNumber(sequence: number, standing: StandingClaim | null): Placement {
  const { first, last } = acceptedNumbers(standing);
  if (sequence < first) return "stale";
  return sequence > last ? "out-of-reach" : "accepted";
}

/** Tells whether a claim is the one that stands. */
export function isStanding(claim: Claim, standing: StandingClaim | null): boolean {
  return claim.sequence === standing?.sequence && claim.address === standing.payout;
}

/**
 * Finds the claim that matters most among those published: the largest one the
 * contract accepts now, else the one that stands, else the largest.
 *
 * @param claims - the largest number first.
 */
export function pickClaim(
  claims: PublishedClaim[],
  standing: StandingClaim | null,
): PublishedClaim | undefined {
  return (
    claims.find(({ sequence }) => placeNumber(sequence, standing) === "accepted") ??
    claims.find((claim) => isStanding(claim, standing)) ??
    claims[0]
  );
}

/**
 * Lists the addresses that compete for a package: the standing claim's, and
 * those of the published claims that are not stale. More than one means that a
 * person has to choose: npm's signature does not say which one is the owner's.
 */
export function competingAddresses(
  claims: PublishedClaim[],
  standing: StandingClaim | null,
): string[] {
  const open = claims.filter(({ sequence }) => placeNumber(sequence, standing) !== "stale");
  // A standing claim that nothing can replace has no competitor.
  if (open.length === 0) return [];
  return [...new Set([...(standing ? [standing.payout] : []), ...open.map(({ address }) => address)])];
}

/**
 * Chooses the number of the next claim to publish, among those that the
 * contract accepts and that no version ever used.
 *
 * Takes the first one that no other version could replace at once, else the
 * first that only versions for the same address could. If there is none, takes
 * the largest, which leaves the fewest versions for other addresses above it.
 *
 * @param used - every claim ever published, removed ones included: whoever
 *   kept a signature can still submit it.
 * @returns null if every number is used.
 */
export function chooseNumber(
  used: Claim[],
  standing: StandingClaim | null,
  address: string,
): number | null {
  const { first, last } = acceptedNumbers(standing);
  const taken = new Set(used.map(({ sequence }) => sequence));
  const free: number[] = [];
  // 0 only comes last: the contract takes it as a first claim, but people count from 1.
  for (let sequence = Math.max(first, 1); sequence <= last; sequence++) {
    if (!taken.has(sequence)) free.push(sequence);
  }
  return (
    free.find((sequence) => findNext(sequence, used).length === 0) ??
    free.find((sequence) => findRivals(sequence, used, address).length === 0) ??
    free.at(-1) ??
    (first === 0 && !taken.has(0) ? 0 : null)
  );
}

/** Lists the versions for another address that could replace claim `sequence` as soon as it stands. */
export function findRivals(sequence: number, used: Claim[], address: string): Claim[] {
  return findNext(sequence, used).filter((claim) => claim.address !== address);
}

/** Lists the versions that the contract would accept after claim `sequence`. */
function findNext(sequence: number, used: Claim[]): Claim[] {
  return used.filter((claim) => claim.sequence > sequence && claim.sequence <= sequence + MAX_CLAIM_STEP);
}
