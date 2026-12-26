import type { Deposit } from "../../../cli/src/core/contract-values.ts";
import { TOKENS, type Token } from "../../../cli/src/core/deployments.ts";
import { formatAmount } from "../../../cli/src/core/format.ts";
import { retry } from "../../../cli/src/core/retry.ts";
import { describeRefund } from "../claim-status.ts";
import { shortAddress } from "../components/links.tsx";
import { LoadError, Skeleton } from "../components/loading.tsx";
import { Time } from "../components/time.tsx";
import { TransactionResult } from "../components/transaction-progress.tsx";
import { WalletPanel } from "../components/wallet-panel.tsx";
import { isUnderWay, useLoad, useTransaction, useWallet } from "../hooks.ts";
import type { Mode } from "../mode.ts";
import type { PackageState } from "./use-package.ts";

/** Shows what the visitor paid. `read` is the latest reading of the contract: a new one reads the payments again. */
export function Refunds({
  name,
  mode: { escrow, deployment },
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
  const { claim } = read;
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
  const { state, run, check } = useTransaction(escrow, onDone);
  const busy = isUnderWay(state);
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
      {wallet &&
        deposits.data?.map(({ token, deposit }) => {
          const refund = describeRefund(deposit, claim, now, deployment.refundPeriod);
          return (
            <div class="payment">
              <p>
                <strong>{formatAmount(deposit.amount, token)}</strong>, latest payment on{" "}
                <Time seconds={deposit.fundedAt} />.{" "}
                {refund.open ? (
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
              {refund.open && (
                <button
                  type="button"
                  aria-busy={busy}
                  onClick={() => run(wallet, (signer) => escrow.refund(signer, name, token.contractId))}
                >
                  Take back {formatAmount(deposit.amount, token)}
                </button>
              )}
            </div>
          );
        })}
      <TransactionResult state={state} check={check} done="The money is back in your account" />
    </section>
  );
}
