import { useEffect, useState } from "preact/hooks";
import type { Token } from "bumptip/core/deployments.ts";
import type { Escrow } from "bumptip/core/escrow.ts";
import { formatAmount } from "bumptip/core/format.ts";
import type { Signer } from "bumptip/core/signer.ts";
import type { Receipt } from "bumptip/core/transactions.ts";
import type { PendingTransaction, PendingTransactions } from "../pending.ts";
import { useTransaction, type TransactionState } from "../use-transaction.ts";
import type { Wallet } from "../wallet.ts";

/**
 * A refund or a release that every tab knows about, from its sending to its
 * result: until then, no tab sends it again.
 *
 * @param pending - where it is remembered: always the same one for a component.
 */
export function useEscrowAction(escrow: Escrow, pending: PendingTransactions, onDone: () => void) {
  /** What was sent last, from here or from another tab. */
  const [sent, setSent] = useState<PendingTransaction | null>(() => pending.get());
  const transaction = useTransaction(escrow, onDone, sent);
  const { state } = transaction;

  /** Shows the transaction whose result is not known yet, if there is one. */
  const follow = (): boolean => {
    const underWay = pending.get();
    if (!underWay) return false;
    setSent(underWay);
    transaction.follow(underWay);
    return true;
  };
  useEffect(() => {
    // One that was sent since the first reading.
    follow();
    return pending.watch(follow);
  }, []);
  useEffect(() => {
    // `forgotten` too: it can no longer pass, and the page shows what the contract holds now.
    // Only the one the result is about: another may have been stored since.
    if (state.status !== "unconfirmed" && "hash" in state && state.hash) pending.settle(state.hash);
  }, [state]);

  /** Has `wallet` sign and sends, unless it was already sent. `about` is what to remember of it. */
  const run = async (
    wallet: Wallet,
    send: (signer: Signer) => Promise<Receipt<unknown>>,
    about: Pick<PendingTransaction, "total" | "packages">,
  ) => {
    if (follow()) return;
    let isStored = false;
    await transaction.run(wallet, send, (signed) => {
      // Told to `follow` as well, which notes it.
      pending.add({ ...signed, ...about });
      isStored = true;
    });
    // Another tab may have sent it during the signature: show that rather than a refusal.
    if (!isStored) follow();
  };

  const isAboutSent = "hash" in state && state.hash === sent?.hash;
  return {
    state,
    check: transaction.check,
    run,
    /** What `state` is about, once it was sent: the page may no longer show its amount elsewhere. */
    about: isAboutSent ? sent : null,
  };
}

/**
 * Names the money of a refund or a release. What was asked for may differ from
 * what the contract sent: once it passed, only its receipt gives an amount.
 */
export function nameMoney(
  state: TransactionState,
  about: PendingTransaction | null,
  token: Token,
): string | undefined {
  if (state.status !== "done") return about?.total;
  return typeof state.value === "bigint" ? formatAmount(state.value, token) : token.symbol;
}
