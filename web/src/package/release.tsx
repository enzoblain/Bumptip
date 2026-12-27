import { Fragment } from "preact";
import type { StandingClaim } from "bumptip/core/contract-values.ts";
import { TOKENS } from "bumptip/core/deployments.ts";
import { formatAmount } from "bumptip/core/format.ts";
import { FullAddress } from "../components/links.tsx";
import { TransactionResult } from "../components/transaction-progress.tsx";
import { WalletPanel } from "../components/wallet-panel.tsx";
import type { Mode } from "../mode.ts";
import { pendingRelease } from "../pending-actions.ts";
import { isUnderWay } from "../use-transaction.ts";
import { useWallet } from "../wallet-context.ts";
import { nameMoney, useEscrowAction } from "./use-escrow-action.ts";
import type { Balance } from "./use-package.ts";

/** Offers to send what waits, except what is already on its way. Stays after the last payment to say that it passed. */
export function Release({
  name,
  mode,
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
  const { escrow } = mode;
  // The tokens never change, so neither does the number of hooks.
  const releases = TOKENS.map((token) => ({
    token,
    amount: waiting.find((balance) => balance.token === token)?.amount ?? 0n,
    // oxlint-disable-next-line react/rules-of-hooks
    ...useEscrowAction(escrow, pendingRelease({ mode, name, token }), onDone),
  }));
  const offered = releases.filter(({ amount, state }) => amount > 0n && state.status !== "unconfirmed");
  if (offered.length === 0 && releases.every(({ state }) => state.status === "idle")) return null;
  return (
    <section aria-labelledby="release-title">
      <h2 id="release-title">Send the money to the claimed address</h2>
      <p>
        Any account can do it and only pays the network fee. The money goes to{" "}
        <FullAddress address={claim.payout} />.
      </p>
      {offered.length > 0 && !wallet && <WalletPanel />}
      {offered.length > 0 && wallet && (
        <div class="actions start">
          {offered.map(({ token, amount, state, run }) => (
            <button
              // Without it, the focus would pass from a button that goes to the next token's.
              key={token.contractId}
              type="button"
              class="primary"
              aria-busy={isUnderWay(state)}
              onClick={() =>
                run(wallet, (signer) => escrow.release(signer, name, token.contractId), {
                  total: formatAmount(amount, token),
                  packages: [name],
                })
              }
            >
              Send {formatAmount(amount, token)}
            </button>
          ))}
        </div>
      )}
      {releases.map(({ token, state, check, about }) => {
        const money = nameMoney(state, about, token);
        return (
          <Fragment key={token.contractId}>
            {money && <p>{money} for the claimed address.</p>}
            <TransactionResult state={state} check={check} done="The money was sent to the claimed address" />
          </Fragment>
        );
      })}
    </section>
  );
}
