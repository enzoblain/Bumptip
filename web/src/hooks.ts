import { createContext } from "preact";
import { useCallback, useContext, useEffect, useRef, useState } from "preact/hooks";
import type { Escrow } from "../../cli/src/core/escrow.ts";
import type { SignedTransaction, Signer } from "../../cli/src/core/signer.ts";
import type { Receipt } from "../../cli/src/core/transactions.ts";
import { UnconfirmedError, UserError } from "../../cli/src/core/user-error.ts";
import { LatestRequest } from "./review.ts";
import type { Wallet } from "./wallet.ts";

/** The connected account, shared by every page. */
export const WalletContext = createContext<{
  wallet: Wallet | null;
  setWallet(wallet: Wallet | null): void;
}>({ wallet: null, setWallet: () => {} });

/** Returns the connected account and how to change it. */
export const useWallet = () => useContext(WalletContext);

/** Turns any failure into a sentence for the visitor. */
export function explain(error: unknown): string {
  if (error instanceof UserError) return error.message;
  console.error(error);
  return "Something unexpected stopped this page. Reload it and try again.";
}

/** Something read from a server. Older data stays while it is read again. */
export interface Loaded<T> {
  data?: T;
  error?: string;
  loading: boolean;
  reload(): void;
}

/** Reads something when the page opens and each time a dependency changes. */
export function useLoad<T>(read: () => Promise<T>, dependencies: unknown[]): Loaded<T> {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({
    loading: true,
  });
  const requests = useRef(new LatestRequest()).current;
  const load = useCallback(async () => {
    const isLatest = requests.start();
    setState(({ data }) => ({ data, loading: true }));
    let result: { data?: T; error?: string };
    try {
      result = { data: await read() };
    } catch (error) {
      result = { error: explain(error) };
    }
    // An answer that comes after a newer request is dropped.
    if (isLatest()) setState(({ data }) => ({ data, ...result, loading: false }));
  }, dependencies);
  useEffect(() => {
    void load();
    return () => requests.cancel();
  }, [load]);
  return { ...state, reload: load };
}

/** Where a transaction is. */
export type TransactionState =
  | { status: "idle" | "signing" | "sending" }
  /** `hash` is absent when nothing was sent. */
  | { status: "failed"; message: string; hash?: string }
  | ({ status: "unconfirmed" } & SignedTransaction)
  /** Too old for the server: nobody can tell from here whether it passed. */
  | { status: "forgotten"; hash: string }
  | { status: "done"; hash: string };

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
      const { hash } = await send({
        address: wallet.address,
        sign: (transaction) => wallet.sign(transaction),
        beforeSend(transaction) {
          beforeSend?.(transaction);
          sentHash = transaction.hash;
          setState({ status: "sending" });
        },
      });
      setState({ status: "done", hash });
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

/**
 * Follows the network's time, once a second, from the latest reading of it.
 * Never goes back: the last ledger closed a few seconds before it is read, and
 * what a date just allowed would disappear.
 *
 * @param ledgerTime - undefined until it is read; the clock then says 0.
 */
export function useLedgerClock(ledgerTime: number | undefined): number {
  const [, tick] = useState(0);
  const start = useRef({ time: 0, at: performance.now() }).current;
  const isRead = ledgerTime !== undefined;
  useEffect(() => {
    if (!isRead) return;
    const timer = setInterval(() => tick((count) => count + 1), 1000);
    return () => clearInterval(timer);
  }, [isRead]);
  if (!isRead) return 0;
  const passed = Math.floor((performance.now() - start.at) / 1000);
  if (ledgerTime > start.time + passed) {
    Object.assign(start, { time: ledgerTime, at: performance.now() });
    return ledgerTime;
  }
  return start.time + passed;
}
