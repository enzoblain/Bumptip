import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Token } from "../../../cli/src/core/deployments.ts";
import { formatAmount } from "../../../cli/src/core/format.ts";
import { explain, isUnderWay, useTransaction, useWallet } from "../hooks.ts";
import type { Mode } from "../mode.ts";
import { parseAmount, splitAmount } from "../payment.ts";
import { PendingTransactions, type PendingTransaction } from "../pending.ts";
import {
  findChangedClaims,
  InsufficientBalance,
  LatestRequest,
  prepareReview,
  readClaims,
  type Review,
} from "../review.ts";

/** One payment under way for each contract, whatever the page that sent it. */
const PENDING = { real: new PendingTransactions("pending"), test: new PendingTransactions("test-pending") };

/** What the form asks for now. */
export interface PaymentForm {
  /** As it was typed. */
  amount: string;
  token: Token;
  packages: string[];
}

/**
 * Takes a payment from the form to its result: a review that no longer
 * follows the form, then a transaction that every tab knows about.
 *
 * @param focusAmount - called when the amount is what stops the review.
 */
export function usePayment(
  { escrow, testData }: Pick<Mode, "escrow" | "testData">,
  form: PaymentForm,
  focusAmount: () => void,
) {
  const { wallet } = useWallet();
  const payments = testData ? PENDING.test : PENDING.real;
  const [errors, setErrors] = useState<{ amount?: string; review?: string }>({});
  const [review, setReview] = useState<Review | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** Why the last press on "Pay" sent nothing. */
  const [stopped, setStopped] = useState<string | null>(null);
  const [paid, setPaid] = useState<PendingTransaction | null>(() => payments.get());
  const request = useRef(new LatestRequest()).current;
  /** Known at once, when the page has not shown yet that "Pay" was pressed. */
  const beingPaid = useRef<Review | null>(null);
  const transaction = useTransaction(escrow, undefined, paid);
  const { state } = transaction;
  const busy = isUnderWay(state);

  /** Drops the review under way: it would describe another payment than the form does now. */
  const cancelReview = () => {
    request.cancel();
    setReviewing(false);
    setConfirming(false);
    setErrors({});
  };

  /** Shows the payment that another page or tab sent, if its result is not known yet. */
  const followOther = (): boolean => {
    const other = payments.get();
    if (!other || transaction.busy.current) return false;
    cancelReview();
    setReview(null);
    setPaid(other);
    transaction.follow(other);
    return true;
  };
  const latestFollow = useRef(followOther);
  latestFollow.current = () => state.status !== "done" && followOther();
  useEffect(() => payments.watch(() => latestFollow.current()), []);

  // Before anything can be pressed again: later, it would drop a review of the new account.
  useLayoutEffect(() => {
    cancelReview();
    setReview(null);
  }, [wallet]);
  useEffect(() => {
    // Not before: a page that closed meanwhile showed nothing, and the next one must.
    // Only the one the result is about: another payment may have been stored since.
    if ((state.status === "done" || state.status === "failed") && state.hash) payments.settle(state.hash);
  }, [state]);

  const readForm = () => {
    const amount = parseAmount(form.amount, form.token);
    return { amount, split: splitAmount(amount, form.packages, form.token) };
  };
  const preview = (() => {
    try {
      return readForm().split;
    } catch {
      return null;
    }
  })();

  const validateAmount = () => {
    try {
      readForm();
      setErrors((current) => ({ ...current, amount: undefined }));
      return true;
    } catch (error) {
      setErrors((current) => ({ ...current, amount: explain(error) }));
      return false;
    }
  };

  const openReview = async () => {
    if (reviewing || followOther()) return;
    if (!validateAmount()) {
      focusAmount();
      return;
    }
    if (!wallet) {
      setErrors({ review: "Connect an account above first: it pays and signs." });
      return;
    }
    const isWanted = request.start();
    setErrors({});
    setReviewing(true);
    try {
      const { token, packages } = form;
      const order = { wallet, token, amount: readForm().amount, packages };
      const prepared = await prepareReview(escrow, order);
      if (!isWanted()) return;
      transaction.reset();
      setStopped(null);
      setReview(prepared);
      scrollTo(0, 0);
    } catch (error) {
      if (!isWanted()) return;
      if (error instanceof InsufficientBalance) {
        setErrors({ amount: error.message });
        focusAmount();
      } else setErrors({ review: explain(error) });
    } finally {
      if (isWanted()) setReviewing(false);
    }
  };

  const pay = async (reviewed: Review) => {
    if (beingPaid.current === reviewed) return;
    beingPaid.current = reviewed;
    setStopped(null);
    try {
      await payments.exclusively(() => confirmAndSend(reviewed));
    } catch (error) {
      // The other tab may have sent its payment since: show it rather than a refusal.
      if (!followOther()) setStopped(explain(error));
    } finally {
      if (beingPaid.current === reviewed) beingPaid.current = null;
    }
  };

  const confirmAndSend = async (reviewed: Review) => {
    if (followOther()) return;
    const { wallet: payer, token, amount, split } = reviewed;
    const packages = split.payments.map((payment) => payment.package);
    const isWanted = request.start();
    setConfirming(true);
    try {
      // The review may have been open for hours, and money follows the claim that stands when it arrives.
      const reading = await readClaims(escrow, packages);
      if (!isWanted()) return;
      const changed = findChangedClaims(reviewed, reading);
      if (changed.length > 0) {
        transaction.reset();
        setReview(Object.freeze({ ...reviewed, ...reading }));
        setStopped(
          `What happens to the money changed since you opened this review, for ${changed.join(", ")}. Read it again below, then pay if you still want to.`,
        );
        scrollTo(0, 0);
        return;
      }
    } catch (error) {
      if (isWanted()) setStopped(explain(error));
      return;
    } finally {
      if (isWanted()) setConfirming(false);
    }
    await transaction.run(
      payer,
      (signer) => escrow.fund(signer, token.contractId, split.payments),
      (signed) => {
        const payment = { ...signed, total: formatAmount(amount, token), packages };
        payments.add(payment);
        setPaid(payment);
      },
    );
  };

  return {
    /** How the form's amount is shared, or null while it cannot be. */
    preview,
    errors,
    validateAmount,
    cancelReview,
    openReview,
    reviewing,
    review,
    /** Goes back from the review to the form, and forgets what became of the last try. */
    edit() {
      transaction.reset();
      setReview(null);
    },
    pay,
    stopped,
    confirming,
    busy,
    /** The payment that was sent last, from here or from another tab. */
    paid,
    state,
    check: transaction.check,
    /** Leaves the result of a payment, for the form or for a payment of another tab. */
    closeResult() {
      if (paid) payments.settle(paid.hash);
      transaction.reset();
      setReview(null);
      setPaid(null);
      followOther();
    },
  };
}

export type PaymentFlow = ReturnType<typeof usePayment>;
