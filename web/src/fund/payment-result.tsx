import { FocusedHeading } from "../components/focused-heading.tsx";
import { CompleteClaimLink, TransactionLink } from "../components/links.tsx";
import { TransactionProgress } from "../components/transaction-progress.tsx";
import type { PendingTransaction } from "../pending.ts";
import { formatRoute } from "../route.ts";
import { countPackages } from "./split.tsx";
import type { PaymentFlow } from "./use-payment.ts";

/** Says that a payment passed, and where to follow what it becomes. */
export function PaymentDone({
  paid,
  testData,
  onStartAgain,
}: {
  paid: PendingTransaction;
  testData: boolean;
  onStartAgain(): void;
}) {
  return (
    <>
      <FocusedHeading>
        {paid.total} set aside for {nameRecipients(paid)}
      </FocusedHeading>
      <p>
        The payment is confirmed on testnet. <TransactionLink hash={paid.hash} />
      </p>
      <CompleteClaimLink />
      <h2>Follow what happens</h2>
      <p>
        Nobody warns the authors: tell them. Each package has a page to share, with its money and
        its claim.
      </p>
      <ul class="links">
        {paid.packages.map((paidName) => (
          <li>
            <a href={formatRoute({ testData, page: "package", name: paidName })}>
              <code>{paidName}</code>
            </a>
          </li>
        ))}
      </ul>
      <button type="button" class="primary" onClick={onStartAgain}>
        Pay other packages
      </button>
    </>
  );
}

/** Follows a payment sent before this page was opened, or by another tab. */
export function LastPayment({
  paid,
  state,
  check,
  onClose,
}: Pick<PaymentFlow, "state" | "check"> & { paid: PendingTransaction; onClose(): void }) {
  return (
    <>
      <FocusedHeading>Your last payment</FocusedHeading>
      <p>
        {paid.total} for {nameRecipients(paid)}.
      </p>
      <TransactionProgress state={state} check={check} />
      {(state.status === "failed" || state.status === "forgotten") && (
        <button type="button" class="primary" onClick={onClose}>
          Prepare a payment
        </button>
      )}
    </>
  );
}

function nameRecipients({ packages }: PendingTransaction): string {
  return packages.length === 1 ? packages[0]! : countPackages(packages.length);
}
