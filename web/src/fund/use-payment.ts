import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { formatAmount } from "../../../cli/src/core/format.ts";
import { InsufficientBalance } from "../../../cli/src/core/user-error.ts";
import { explain } from "../explain.ts";
import type { Mode } from "../mode.ts";
import { PendingTransactions, type PendingTransaction } from "../pending.ts";
import type { Review } from "../review.ts";
import { isUnderWay, useTransaction } from "../use-transaction.ts";
import { useWallet } from "../wallet-context.ts";
import { useFollowing } from "./use-following.ts";
import { readForm, useFormCheck, type PaymentForm } from "./use-form-check.ts";
import { useReview } from "./use-review.ts";

/** One payment under way for each contract, whatever the page that sent it. */
const PENDING = {
  real: new PendingTransactions("pending"),
  test: new PendingTransactions("test-pending"),
};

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
  const [paid, setPaid] = useState<PendingTransaction | null>(() => payments.get());
  const transaction = useTransaction(escrow, undefined, paid);
  const { preview, errors, setErrors, validateAmount } = useFormCheck(form);
  const reviewFlow = useReview(escrow, transaction.reset);

  const cancelReview = () => {
    reviewFlow.cancel();
    setErrors({});
  };
  const closeReview = () => {
    cancelReview();
    reviewFlow.close();
  };
  const followOther = useFollowing(payments, transaction, (other) => {
    closeReview();
    setPaid(other);
  });
  // Before anything can be pressed again: later, it would drop a review of the new account.
  useLayoutEffect(closeReview, [wallet]);

  const openReview = async () => {
    if (reviewFlow.loading || followOther()) return;
    if (!validateAmount()) {
      focusAmount();
      return;
    }
    if (!wallet) {
      setErrors({ review: "Connect an account above first: it pays and signs." });
      return;
    }
    setErrors({});
    const { token, packages } = form;
    await reviewFlow.load({ wallet, token, amount: readForm(form).amount, packages }, (error) => {
      if (error instanceof InsufficientBalance) {
        setErrors({ amount: error.message });
        focusAmount();
      } else setErrors({ review: explain(error) });
    });
  };

  /** Has the account of the review sign and sends, unless a payment is already under way. */
  const send = async ({ wallet: payer, token, amount, split }: Review) => {
    await transaction.run(
      payer,
      (signer) => escrow.fund(signer, token.contractId, split.payments),
      (signed) => {
        const packages = split.payments.map((payment) => payment.package);
        const payment = { ...signed, total: formatAmount(amount, token), packages };
        payments.add(payment);
        setPaid(payment);
      },
    );
  };
  const confirmAndSend = async (reviewed: Review) => {
    if (followOther()) return;
    await reviewFlow.confirm(reviewed, () => send(reviewed));
  };
  const pay = useSinglePress(async (reviewed: Review) => {
    reviewFlow.setStopped(null);
    try {
      await payments.exclusively(() => confirmAndSend(reviewed));
    } catch (error) {
      // The other tab may have sent its payment since: show it rather than a refusal.
      if (!followOther()) reviewFlow.setStopped(explain(error));
    }
  });

  return {
    /** How the form's amount is shared, or null while it cannot be. */
    preview,
    errors,
    validateAmount,
    /** Drops the review that loads: it would describe another payment than the form does now. */
    cancelReview,
    openReview,
    reviewing: reviewFlow.loading,
    review: reviewFlow.review,
    /** Goes back from the review to the form, and forgets what became of the last try. */
    edit() {
      transaction.reset();
      reviewFlow.close();
    },
    pay,
    stopped: reviewFlow.stopped,
    confirming: reviewFlow.confirming,
    busy: isUnderWay(transaction.state),
    /** The payment that was sent last, from here or from another tab. */
    paid,
    state: transaction.state,
    check: transaction.check,
    /** Leaves the result of a payment, for the form or for a payment of another tab. */
    closeResult() {
      if (paid) payments.settle(paid.hash);
      transaction.reset();
      reviewFlow.close();
      setPaid(null);
      followOther();
    },
  };
}

/** Ignores a press about something that a press is already dealing with. */
function useSinglePress<T extends object>(act: (about: T) => Promise<void>) {
  /** Known at once, when the page has not shown yet that the button was pressed. */
  const underWay = useRef<T | null>(null);
  return async (about: T) => {
    if (underWay.current === about) return;
    underWay.current = about;
    try {
      await act(about);
    } finally {
      if (underWay.current === about) underWay.current = null;
    }
  };
}

/** What {@link usePayment} gives to the components that show the payment. */
export type PaymentFlow = ReturnType<typeof usePayment>;
