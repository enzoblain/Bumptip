import { useEffect, useRef } from "preact/hooks";
import type { PendingTransaction, PendingTransactions } from "../pending.ts";
import type { useTransaction } from "../use-transaction.ts";

/**
 * Follows the payment that another page or tab sent, and forgets a payment once
 * its result is shown.
 *
 * @param onFollow - called with the other payment, just before it is followed.
 * @returns a function that shows the payment under way, if there is one that
 * this page did not send. It tells whether it did.
 */
export function useFollowing(
  payments: PendingTransactions,
  { state, busy, follow }: ReturnType<typeof useTransaction>,
  onFollow: (other: PendingTransaction) => void,
): () => boolean {
  const followOther = () => {
    const other = payments.get();
    if (!other || busy.current) return false;
    onFollow(other);
    follow(other);
    return true;
  };
  const latestFollow = useRef(followOther);
  // A result that is being read stays.
  latestFollow.current = () => state.status !== "done" && followOther();
  useEffect(() => payments.watch(() => latestFollow.current()), []);

  useEffect(() => {
    // Not before: a page that closed meanwhile showed nothing, and the next one must.
    // Only the one the result is about: another payment may have been stored since.
    if ((state.status === "done" || state.status === "failed") && state.hash) payments.settle(state.hash);
  }, [state]);

  return followOther;
}
