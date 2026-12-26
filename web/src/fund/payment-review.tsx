import { XLM, type Deployment } from "../../../cli/src/core/deployments.ts";
import { formatAmount } from "../../../cli/src/core/format.ts";
import { FocusedHeading } from "../components/focused-heading.tsx";
import { FullAddress } from "../components/links.tsx";
import { Notice } from "../components/notice.tsx";
import { inWords, Time } from "../components/time.tsx";
import { TransactionProgress } from "../components/transaction-progress.tsx";
import type { Review } from "../review.ts";
import { countPackages, Rounding } from "./split.tsx";
import type { PaymentFlow } from "./use-payment.ts";

/** Shows a payment as it will be signed. Only `review` counts here, never the form. */
export function PaymentReview({
  review,
  payment: { stopped, state, check, busy, confirming, edit, pay },
  deployment,
  onLeaveOut,
}: {
  review: Review;
  payment: PaymentFlow;
  deployment: Deployment;
  onLeaveOut(name: string): void;
}) {
  const { wallet, token, split, amount, balance, fee, claims } = review;
  return (
    <>
      <FocusedHeading>Review your payment</FocusedHeading>
      {stopped && (
        <Notice tone="error" title="Nothing was sent">
          <p>{stopped}</p>
        </Notice>
      )}
      <dl class="summary">
        <dt>You pay</dt>
        <dd>
          {formatAmount(amount, token)}, plus a network fee of at most {formatAmount(fee, XLM)}
        </dd>
        <dt>To</dt>
        <dd>{countPackages(split.payments.length)}, in one transaction</dd>
        <dt>From</dt>
        <dd>
          <FullAddress address={wallet.address} />
          <br />
          It has {formatAmount(balance, token)}
        </dd>
        {claims.length < split.payments.length && (
          <>
            <dt>If nobody claims</dt>
            <dd>
              You can take the money back {inWords(deployment.refundPeriod)} after your latest
              payment to the package
            </dd>
          </>
        )}
      </dl>

      {claims.length > 0 && (
        <StandingClaims
          review={review}
          deployment={deployment}
          locked={busy || confirming || state.status === "unconfirmed"}
          onLeaveOut={onLeaveOut}
        />
      )}

      <h2>What each package gets</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Package</th>
            <th scope="col" class="number">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {split.payments.map((payment) => (
            <tr>
              <th scope="row">
                <code>{payment.package}</code>
              </th>
              <td class="number">{formatAmount(payment.amount, token)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Rounding split={split} token={token} />
      <TransactionProgress state={state} check={check} />
      {state.status !== "unconfirmed" && (
        <div class="actions">
          <button type="button" disabled={busy || confirming} onClick={edit}>
            Edit payment
          </button>
          <button type="button" class="primary" aria-busy={busy || confirming} onClick={() => pay(review)}>
            {confirming ? "Checking the claims again…" : busy ? "Paying…" : `Pay ${formatAmount(amount, token)}`}
          </button>
        </div>
      )}
    </>
  );
}

/** The packages whose money follows a claim that stands, with what that means for the payer. */
function StandingClaims({
  review: { token, split, claims, now },
  deployment,
  locked,
  onLeaveOut,
}: {
  review: Review;
  deployment: Deployment;
  /** While a payment is under way. */
  locked: boolean;
  onLeaveOut(name: string): void;
}) {
  return (
    <section aria-labelledby="claimed-title">
      <h2 id="claimed-title">
        {claims.length === 1 ? "1 package is" : `${claims.length} packages are`} already claimed
      </h2>
      <p>
        New money follows the claim that stands. Check that each address belongs to the author:
        if someone stole the npm account, the claim can be permanent, and every later payment
        goes to them, even after the owner recovers the account.
      </p>
      {claims.map(({ name: claimed, claim }) => (
        <Notice
          tone="warning"
          title={`${claimed}: ${formatAmount(split.payments.find((payment) => payment.package === claimed)!.amount, token)} will go to the address below`}
        >
          <p>
            <FullAddress address={claim.payout} />
          </p>
          <p>
            Claimed on <Time seconds={claim.releaseAt - deployment.claimDelay} />.{" "}
            {now < claim.releaseAt ? (
              <>
                You can take your money back until <Time seconds={claim.releaseAt} />. After
                that, anyone can send it to this address.
              </>
            ) : (
              "Its public delay is over: your money can be sent there at once, and you may have no time to take it back."
            )}
          </p>
          <button type="button" disabled={locked} onClick={() => onLeaveOut(claimed)}>
            Leave out {claimed}
          </button>
        </Notice>
      ))}
    </section>
  );
}
