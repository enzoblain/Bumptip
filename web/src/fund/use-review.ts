import { useRef, useState } from "preact/hooks";
import type { Escrow } from "../../../cli/src/core/escrow.ts";
import { explain } from "../explain.ts";
import { LatestRequest } from "../latest-request.ts";
import { findChangedClaims, prepareReview, readClaims, type Order, type Review } from "../review.ts";

/**
 * Loads the review of a payment, and reads its claims again before the payment
 * is sent. One of them runs at a time: the latest.
 *
 * @param onShow - called just before a review is shown.
 */
export function useReview(escrow: Escrow, onShow: () => void) {
  const [review, setReview] = useState<Review | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** Why the last press on "Pay" sent nothing. */
  const [stopped, setStopped] = useState<string | null>(null);
  const request = useRef(new LatestRequest()).current;

  const show = (next: Review, why: string | null) => {
    onShow();
    setStopped(why);
    setReview(next);
    scrollTo(0, 0);
  };

  /** Shows the review of `order`, or calls `onError`. Does neither if it was cancelled meanwhile. */
  const load = async (order: Order, onError: (error: unknown) => void) => {
    const isWanted = request.start();
    setLoading(true);
    try {
      const prepared = await prepareReview(escrow, order);
      if (isWanted()) show(prepared, null);
    } catch (error) {
      if (isWanted()) onError(error);
    } finally {
      if (isWanted()) setLoading(false);
    }
  };

  /**
   * Calls `send` if the claims are still those of `reviewed`. If not, shows
   * what changed: the visitor has to press "Pay" again.
   */
  const confirm = async (reviewed: Review, send: () => Promise<void>) => {
    const isWanted = request.start();
    setConfirming(true);
    try {
      // The review may have been open for hours, and money follows the claim that stands when it arrives.
      const reading = await readClaims(
        escrow,
        reviewed.split.payments.map((payment) => payment.package),
      );
      if (!isWanted()) return;
      const changed = findChangedClaims(reviewed, reading);
      if (changed.length > 0) {
        show(
          Object.freeze({ ...reviewed, ...reading }),
          `What happens to the money changed since you opened this review, for ${changed.join(", ")}. Read it again below, then pay if you still want to.`,
        );
        return;
      }
    } catch (error) {
      if (isWanted()) setStopped(explain(error));
      return;
    } finally {
      if (isWanted()) setConfirming(false);
    }
    await send();
  };

  return {
    review,
    loading,
    confirming,
    stopped,
    setStopped,
    load,
    confirm,
    /** Drops what is being read: it would describe another payment than the form does now. */
    cancel() {
      request.cancel();
      setLoading(false);
      setConfirming(false);
    },
    close: () => setReview(null),
  };
}
