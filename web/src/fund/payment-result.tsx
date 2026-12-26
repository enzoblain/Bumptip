import { FocusedHeading } from "../components/focused-heading.tsx";
import { CompleteClaimLink, TransactionLink } from "../components/links.tsx";
import { TransactionProgress } from "../components/transaction-progress.tsx";
import { TellAuthor } from "../components/tell-author.tsx";
import type { Mode } from "../mode.ts";
import type { PendingTransaction } from "../pending.ts";
import { formatRoute } from "../route.ts";
import { countPackages } from "./split.tsx";
import type { PaymentFlow } from "./use-payment.ts";

/** Says that a payment passed, and where to follow what it becomes. */
export function PaymentDone({
  paid,
  claimed,
  mode: { testData, deployment },
  findAuthorPage,
  onStartAgain,
}: {
  paid: PendingTransaction;
  /** The packages that already have a claim, or null when this page did not read their claims. */
  claimed: readonly string[] | null;
  mode: Pick<Mode, "testData" | "deployment">;
  findAuthorPage(name: string): string | null;
  onStartAgain(): void;
}) {
  const { packages, total, hash } = paid;
  const canTell = !testData && !(claimed && packages.every((name) => claimed.includes(name)));
  const showsMessage = canTell && claimed !== null && packages.length === 1;
  return (
    <>
      <FocusedHeading>
        {total} set aside for {nameRecipients(paid)}
      </FocusedHeading>
      <p>
        The payment is confirmed on testnet. <TransactionLink hash={hash} />
      </p>
      {showsMessage && (
        <TellAuthor
          name={packages[0]!}
          // Others may have paid it before: this page did not read the total.
          amounts={[`at least ${total}`]}
          authorPage={findAuthorPage(packages[0]!)}
          deployment={deployment}
        />
      )}
      <CompleteClaimLink />
      <h2>Follow what happens</h2>
      <p>
        Each package has a page to share, with its money and its claim.
        {canTell &&
          !showsMessage &&
          " Bumptip contacts nobody: while a package has no claim, its page has a message that you can send to its author."}
      </p>
      <ul class="links">
        {packages.map((paidName) => (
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
