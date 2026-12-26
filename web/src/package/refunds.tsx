import { useEffect, useState } from "preact/hooks";
import type { Deposit, StandingClaim } from "../../../cli/src/core/contract-values.ts";
import { TOKENS, type Token } from "../../../cli/src/core/deployments.ts";
import { formatAmount } from "../../../cli/src/core/format.ts";
import { retry } from "../../../cli/src/core/retry.ts";
import { describeRefund } from "../claim-status.ts";
import { shortAddress } from "../components/links.tsx";
import { LoadError, Skeleton } from "../components/loading.tsx";
import { Time } from "../components/time.tsx";
import { TransactionResult } from "../components/transaction-progress.tsx";
import { WalletPanel } from "../components/wallet-panel.tsx";
import type { Mode } from "../mode.ts";
import { listPendingRefunds, pendingRefund, watchPendingRefunds, type Pot } from "../pending-actions.ts";
import { useLoad } from "../use-load.ts";
import { isUnderWay } from "../use-transaction.ts";
import { useWallet } from "../wallet-context.ts";
import { useEscrowAction } from "./use-escrow-action.ts";
import type { PackageState } from "./use-package.ts";

/** Shows what the visitor paid. `read` is the latest reading of the contract: a new one reads the payments again. */
export function Refunds({
  name,
  mode,
  read,
  now,
  onDone,
}: {
  name: string;
  mode: Mode;
  read: PackageState;
  now: number;
  onDone(): void;
}) {
  const { wallet } = useWallet();
  const { escrow } = mode;
  const deposits = useLoad(async () => {
    if (!wallet) return [];
    const found = await Promise.all(
      TOKENS.map(async (token) => ({
        token,
        deposit: await retry(() => escrow.getDeposit(wallet.address, name, token.contractId)),
      })),
    );
    return found.filter((line): line is { token: Token; deposit: Deposit } => line.deposit !== null);
  }, [read]);
  const lines = useRefundLines(mode, name, wallet?.address);
  return (
    <section aria-labelledby="refund-title">
      <h2 id="refund-title">Your payments</h2>
      {!wallet && (
        <>
          <p>Connect the account you paid with to see what you can take back, and when.</p>
          <WalletPanel paidBefore />
        </>
      )}
      {wallet && deposits.error && <LoadError title="Your payments could not be read" source={deposits} />}
      {wallet && !deposits.data && deposits.loading && <Skeleton lines={2} label="Reading your payments" />}
      {wallet && deposits.data?.length === 0 && (
        <p>
          The account {shortAddress(wallet.address)} has nothing waiting for this package: it never
          paid, or the money was sent or taken back.
        </p>
      )}
      {lines.map(({ token, account }) => (
        <RefundLine
          key={`${token.contractId}:${account}`}
          pot={{ mode, name, token }}
          account={account}
          deposit={
            account === wallet?.address
              ? deposits.data?.find((line) => line.token === token)?.deposit
              : undefined
          }
          claim={read.claim}
          now={now}
          onDone={onDone}
        />
      ))}
    </section>
  );
}

/** Every token of the connected account, then the refunds of other accounts whose result is not known. */
function useRefundLines(mode: Mode, name: string, connected: string | undefined) {
  const [followed, setFollowed] = useState(() => listPendingRefunds(mode, name));
  useEffect(() => {
    // Lines are only added: one whose refund just ended still says how.
    const update = () =>
      setFollowed((current) => [
        ...current,
        ...listPendingRefunds(mode, name).filter(
          (found) => !current.some((line) => line.token === found.token && line.account === found.account),
        ),
      ]);
    update();
    return watchPendingRefunds(update);
  }, []);
  return [
    ...(connected ? TOKENS.map((token) => ({ token, account: connected })) : []),
    ...followed.filter(({ account }) => account !== connected),
  ];
}

/** What one account paid in one token, with its refund: until its result is known, it is not offered again. */
function RefundLine({
  pot,
  account,
  deposit,
  claim,
  now,
  onDone,
}: {
  pot: Pot & { mode: Mode };
  account: string;
  /** Absent when there is none, or when another account is connected. */
  deposit: Deposit | undefined;
  claim: StandingClaim | null;
  now: number;
  onDone(): void;
}) {
  const { wallet } = useWallet();
  const { name, token } = pot;
  const { escrow, deployment } = pot.mode;
  const { state, check, run, about } = useEscrowAction(escrow, pendingRefund(pot, account), onDone);
  const owner = account === wallet?.address ? "your account" : "the account";
  const refund = deposit && describeRefund(deposit, claim, now, deployment.refundPeriod);
  return (
    <>
      {wallet && deposit && refund && (
        <div class="payment">
          <p>
            <strong>{formatAmount(deposit.amount, token)}</strong>, latest payment on{" "}
            <Time seconds={deposit.fundedAt} />.{" "}
            {state.status === "unconfirmed" ? (
              "You asked to take it back."
            ) : refund.open ? (
              refund.until ? (
                <>
                  You can take it back until <Time seconds={refund.until} />, while the claim's
                  delay runs.
                </>
              ) : (
                "You can take it back: nobody collected it in time."
              )
            ) : (
              <>
                You can take it back from <Time seconds={refund.from} />, or earlier if a new
                claim starts a delay.
                {claim && " Until then, anyone can send it to the claimed address."}
              </>
            )}
          </p>
          {refund.open && state.status !== "unconfirmed" && (
            <button
              type="button"
              aria-busy={isUnderWay(state)}
              onClick={() =>
                run(wallet, (signer) => escrow.refund(signer, name, token.contractId), {
                  total: formatAmount(deposit.amount, token),
                  packages: [name],
                })
              }
            >
              Take back {formatAmount(deposit.amount, token)}
            </button>
          )}
        </div>
      )}
      {!deposit && about && (
        <p>
          {about.total}, back to the account {shortAddress(account)}.
        </p>
      )}
      <TransactionResult state={state} check={check} done={`The money is back in ${owner}`} />
    </>
  );
}
