import { useRef, useState } from "preact/hooks";
import type { Escrow } from "bumptip/core/escrow.ts";
import type { SignedTransaction, Signer } from "bumptip/core/signer.ts";
import type { Receipt } from "bumptip/core/transactions.ts";
import { UnconfirmedError } from "bumptip/core/user-error.ts";
import { explain } from "./explain.ts";
import type { Wallet } from "./wallet.ts";

/** Where a transaction is. */
export type TransactionState =
  | { status: "idle" | "signing" | "sending" }
  /** `hash` is absent when nothing was sent. */
  | { status: "failed"; message: string; hash?: string }
  | ({ status: "unconfirmed" } & SignedTransaction)
  /** Too old for the server: nobody can tell from here whether it passed. */
  | { status: "forgotten"; hash: string }
  /** `value` is what the contract returned, absent when only the outcome is known. */
  | { status: "done"; hash: string; value?: unknown };

/** Tells whether a transaction is being signed or sent. */
export function isUnderWay({ status }: TransactionState): boolean {
  return status === "signing" || status === "sending";
}

/**
 * Sends one transaction at a time and follows it to its result.
 *
 * @param sent - a transaction sent earlier, to follow from the start.
 */
export function useTransaction(escrow: Escrow, onDone?: () => void, sent?: SignedTransaction | null) {
  const [state, setState] = useState<TransactionState>(
    sent ? { status: "unconfirmed", ...sent } : { status: "idle" },
  );
  const busy = useRef(false);
  /** The transaction whose result is awaited: an answer about any other one comes too late. */
  const awaited = useRef(sent?.hash);

  /** Has `wallet` sign and sends. `beforeSend` is told what is about to be sent, and stops it by throwing. */
  const run = async (
    wallet: Wallet,
    send: (signer: Signer) => Promise<Receipt<unknown>>,
    beforeSend?: (transaction: SignedTransaction) => void,
  ) => {
    if (busy.current) return;
    busy.current = true;
    awaited.current = undefined;
    let sentHash: string | undefined;
    setState({ status: "signing" });
    try {
      const { hash, value } = await send({
        address: wallet.address,
        sign: (transaction) => wallet.sign(transaction),
        beforeSend(transaction) {
          beforeSend?.(transaction);
          sentHash = transaction.hash;
          setState({ status: "sending" });
        },
      });
      setState({ status: "done", hash, value });
      onDone?.();
    } catch (error) {
      if (error instanceof UnconfirmedError) {
        awaited.current = error.hash;
        setState({ status: "unconfirmed", hash: error.hash, validUntil: error.validUntil });
      } else setState({ status: "failed", message: explain(error), hash: sentHash });
    } finally {
      busy.current = false;
    }
  };

  /** Asks the network again about a transaction whose answer was lost. */
  const check = async () => {
    if (state.status !== "unconfirmed") return;
    const { hash, validUntil } = state;
    const outcome = await escrow.findOutcome(hash, validUntil);
    // Several questions can be under way, and another transaction may have been sent since.
    if (outcome === "unknown" || awaited.current !== hash) return;
    awaited.current = undefined;
    if (outcome === "passed") {
      setState({ status: "done", hash });
      onDone?.();
      return;
    }
    if (outcome === "forgotten") {
      setState({ status: "forgotten", hash });
      return;
    }
    setState({
      status: "failed",
      hash,
      message: `The network confirms that transaction ${hash} did not pass: no money moved. You can try again.`,
    });
  };

  /** Follows a transaction sent elsewhere, unless one is under way here. */
  const follow = ({ hash, validUntil }: SignedTransaction) => {
    if (busy.current) return;
    awaited.current = hash;
    setState({ status: "unconfirmed", hash, validUntil });
  };

  const reset = () => {
    awaited.current = undefined;
    setState({ status: "idle" });
  };

  return { state, run, check, follow, busy, reset };
}
