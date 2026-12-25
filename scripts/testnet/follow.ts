import { transactionUrl } from "../../cli/src/core/deployments.ts";
import type { Escrow, Receipt } from "../../cli/src/core/escrow.ts";
import { retry } from "../../cli/src/core/retry.ts";
import { UnconfirmedError, UserError } from "../../cli/src/core/user-error.ts";

const DELAYS = [1000, 2000, 4000, 8000, 16_000];
/** In milliseconds. */
const INTERVAL = 3000;
/** In milliseconds. Testnet closes a ledger every 5 seconds: far beyond, it is stuck. */
const STUCK_AFTER = 180_000;

const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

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
  { delays = DELAYS, interval = INTERVAL }: { delays?: readonly number[]; interval?: number } = {},
): Promise<string> {
  try {
    return (await retry(send, delays)).hash;
  } catch (error) {
    if (!(error instanceof UnconfirmedError)) throw error;
    const { hash, validUntil } = error;
    // Past `validUntil`, the network can only answer that it passed or not.
    for (;;) {
      const outcome = await retry(() => escrow.findOutcome(hash, validUntil), delays);
      if (outcome === "passed") return hash;
      if (outcome !== "unknown" || Date.now() > validUntil * 1000 + STUCK_AFTER) {
        throw new UserError(`Transaction ${hash} did not pass (${outcome}). Look at ${transactionUrl(hash)}`);
      }
      await pause(interval);
    }
  }
}

/** Waits until the network's own clock reaches a time, in Unix seconds. */
export async function waitForLedger(
  escrow: Pick<Escrow, "ledgerTime">,
  time: number,
  interval = INTERVAL,
): Promise<void> {
  const deadline = time * 1000 + STUCK_AFTER;
  while ((await retry(() => escrow.ledgerTime(), DELAYS)) < time) {
    if (Date.now() > deadline) throw new UserError("Testnet's clock does not move. Try again later.");
    await pause(interval);
  }
}
