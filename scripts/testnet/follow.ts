import { transactionUrl } from "../../cli/src/core/deployments.ts";
import type { Escrow } from "../../cli/src/core/escrow.ts";
import { retry } from "../../cli/src/core/retry.ts";
import type { Receipt } from "../../cli/src/core/transactions.ts";
import { UnconfirmedError, UserError } from "../../cli/src/core/user-error.ts";

/** In milliseconds. Waits before a busy server is asked again. */
export const DELAYS = [1000, 2000, 4000, 8000, 16_000];
/** In milliseconds. */
const INTERVAL = 3000;
/** In milliseconds. Testnet closes a ledger every 5 seconds: far beyond, it is stuck. */
const STUCK_AFTER = 180_000;
/** In milliseconds. Longer than a transaction stays valid, and than its expiry takes to show. */
const FOLLOWED_FOR = 420_000;

/** How long to wait, in milliseconds; tests shorten it. */
interface Pace {
  delays?: readonly number[];
  interval?: number;
  limit?: number;
}

const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** What to say about a transaction that left, when nobody can tell how it ended. */
export function unknownResult(hash: string): UserError {
  return new UserError(
    `Transaction ${hash} was sent, but its result is unknown: it may have passed. Look at ${transactionUrl(hash)}`,
  );
}

/**
 * Runs one call of `Escrow` that sends a transaction, and returns its hash
 * once it passed.
 *
 * Starts again only when nothing was sent. Once something was, follows that
 * transaction to its end instead of sending another: nothing is paid twice.
 */
export async function sendOnce(
  escrow: Pick<Escrow, "findOutcome">,
  send: () => Promise<Receipt<unknown>>,
  { delays = DELAYS, interval = INTERVAL, limit = FOLLOWED_FOR }: Pace = {},
): Promise<string> {
  try {
    return (await retry(send, delays)).hash;
  } catch (error) {
    if (!(error instanceof UnconfirmedError)) throw error;
    const { hash, validUntil } = error;
    const start = performance.now();
    for (;;) {
      let outcome;
      try {
        outcome = await retry(() => escrow.findOutcome(hash, validUntil), delays);
      } catch {
        throw unknownResult(hash);
      }
      if (outcome === "passed") return hash;
      if (outcome === "failed" || outcome === "expired") {
        throw new UserError(
          `Transaction ${hash} was sent but did not pass (${outcome}): it changed nothing. Look at ${transactionUrl(hash)}`,
        );
      }
      if (outcome === "forgotten" || performance.now() - start > limit) throw unknownResult(hash);
      await pause(interval);
    }
  }
}

/** Waits until the network's own clock reaches a time, in Unix seconds. This computer's may be wrong. */
export async function waitForLedger(
  escrow: Pick<Escrow, "ledgerTime">,
  time: number,
  { delays = DELAYS, interval = INTERVAL, limit = STUCK_AFTER }: Pace = {},
): Promise<void> {
  let latest = 0;
  let movedAt = performance.now();
  for (;;) {
    const now = await retry(() => escrow.ledgerTime(), delays);
    if (now >= time) return;
    if (now > latest) {
      latest = now;
      movedAt = performance.now();
    } else if (performance.now() - movedAt > limit) {
      throw new UserError("Testnet has stopped closing ledgers. Try again later.");
    }
    await pause(interval);
  }
}
