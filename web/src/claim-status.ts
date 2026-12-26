import type { Deposit, StandingClaim } from "../../cli/src/core/contract-values.ts";
import type { History } from "../../cli/src/core/history.ts";
import type { PublishedClaim } from "../../cli/src/core/registry.ts";

/** What is known about a package's claim. Times are Unix seconds. */
export interface ClaimFacts {
  claim: StandingClaim | null;
  /** Whether money waits in a token the app knows. */
  waiting: boolean;
  /** The network's time, not the visitor's. */
  now: number;
  claimDelay: number;
  /** Null until it is read, or when it cannot be. */
  history: History | null;
}

/** Whether a step of a claim is over, under way or still to come. */
export type StepState = "done" | "current" | "upcoming";

/** The four steps of a claim. */
export interface Timeline {
  published: { state: StepState };
  submitted: { state: StepState; time?: number; hash?: string };
  delay: { state: StepState; ends?: number };
  paid: {
    state: StepState;
    /**
     * `ready`: anyone can send the money. `paid`: payments were found.
     * `nothing`: no money came since the claim. `forgotten`: servers no longer
     * have the events that would tell.
     */
    outcome?: "ready" | "paid" | "nothing" | "forgotten" | "unread";
    hashes: string[];
  };
}

/** Places a package on the way from publication to payment. */
export function describeClaim({ claim, waiting, now, claimDelay, history }: ClaimFacts): Timeline {
  if (!claim) {
    return {
      published: { state: "current" },
      submitted: { state: "upcoming" },
      delay: { state: "upcoming" },
      paid: { state: "upcoming", hashes: [] },
    };
  }

  const submittedAt = claim.releaseAt - claimDelay;
  const claimed = history?.events.find(
    (event) => event.type === "claimed" && event.sequence === claim.sequence,
  );
  const hashes = (history?.events ?? [])
    .filter((event) => event.type === "released" && event.time >= submittedAt)
    .map(({ hash }) => hash);
  const start = {
    published: { state: "done" as const },
    submitted: { state: "done" as const, time: submittedAt, hash: claimed?.hash },
  };
  if (now < claim.releaseAt) {
    return {
      ...start,
      delay: { state: "current", ends: claim.releaseAt },
      paid: { state: "upcoming", hashes: [] },
    };
  }

  const delay = { state: "done" as const, ends: claim.releaseAt };
  if (waiting) return { ...start, delay, paid: { state: "current", outcome: "ready", hashes } };
  if (hashes.length > 0) return { ...start, delay, paid: { state: "done", outcome: "paid", hashes } };
  const outcome = !history ? "unread" : history.since <= submittedAt ? "nothing" : "forgotten";
  return { ...start, delay, paid: { state: "upcoming", outcome, hashes } };
}

/** Whether a payer can take their money back, and until or from when. */
export type RefundStatus = { open: true; until: number | null } | { open: false; from: number };

/** Applies the contract's refund rule: see docs/contract.md. */
export function describeRefund(
  { fundedAt }: Deposit,
  claim: StandingClaim | null,
  now: number,
  refundPeriod: number,
): RefundStatus {
  const releaseAt = claim?.releaseAt ?? 0;
  if (now < releaseAt) return { open: true, until: releaseAt };
  const from = Math.max(fundedAt, releaseAt) + refundPeriod;
  return now >= from ? { open: true, until: null } : { open: false, from };
}

/** Tells whether a published claim would replace the one that stands: nobody brought it to the contract yet. */
export function isUnsubmitted(published: PublishedClaim, claim: StandingClaim | null): boolean {
  return published.sequence > (claim?.sequence ?? -1);
}
