import type { StandingClaim } from "../../../cli/src/core/contract-values.ts";
import { formatAmount } from "../../../cli/src/core/format.ts";
import { FullAddress } from "../components/links.tsx";
import { TransactionResult } from "../components/transaction-progress.tsx";
import { WalletPanel } from "../components/wallet-panel.tsx";
import { isUnderWay, useTransaction, useWallet } from "../hooks.ts";
import type { Mode } from "../mode.ts";
import type { Balance } from "./use-package.ts";

/** Offers to send what waits. Stays after the last payment to say that it passed. */
export function Release({
  name,
  mode: { escrow },
  waiting,
  claim,
  onDone,
}: {
  name: string;
  mode: Mode;
  waiting: Balance[];
  claim: StandingClaim;
  onDone(): void;
}) {
  const { wallet } = useWallet();
  const { state, run, check } = useTransaction(escrow, onDone);
  const busy = isUnderWay(state);
  if (waiting.length === 0 && state.status === "idle") return null;
  return (
    <section aria-labelledby="release-title">
      <h2 id="release-title">Send the money to the claimed address</h2>
      <p>
        Any account can do it and only pays the network fee. The money goes to{" "}
        <FullAddress address={claim.payout} />.
      </p>
      {wallet ? (
        <div class="actions start">
          {waiting.map(({ token, amount }) => (
            <button
              type="button"
              class="primary"
              aria-busy={busy}
              onClick={() => run(wallet, (signer) => escrow.release(signer, name, token.contractId))}
            >
              Send {formatAmount(amount, token)}
            </button>
          ))}
        </div>
      ) : (
        <WalletPanel />
      )}
      <TransactionResult state={state} check={check} done="The money was sent to the claimed address" />
    </section>
  );
}
