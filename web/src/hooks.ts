import { createContext } from "preact";
import { useCallback, useContext, useEffect, useRef, useState } from "preact/hooks";
import type { Escrow, Receipt, Signer } from "../../cli/src/core/escrow.ts";
import { UnconfirmedError, UserError } from "../../cli/src/core/user-error.ts";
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
  const latest = useRef(0);
  const load = useCallback(async () => {
    const request = ++latest.current;
    setState(({ data }) => ({ data, loading: true }));
    let result: { data?: T; error?: string };
    try {
      result = { data: await read() };
    } catch (error) {
      result = { error: explain(error) };
    }
    // An answer that comes after a newer request is dropped.
    if (request === latest.current) setState(({ data }) => ({ data, ...result, loading: false }));
  }, dependencies);
  useEffect(() => {
    void load();
    return () => void latest.current++;
  }, [load]);
  return { ...state, reload: load };
}

/** Where a transaction is. */
export type TransactionState =
  | { status: "idle" | "signing" | "sending" }
  | { status: "failed"; message: string }
  | { status: "unconfirmed"; hash: string; validUntil: number }
  | { status: "done"; hash: string };

/** Sends one transaction at a time and follows it to its result. */
export function useTransaction(escrow: Escrow, onDone: () => void, initial?: TransactionState) {
  const { wallet } = useWallet();
  const [state, setState] = useState<TransactionState>(initial ?? { status: "idle" });
  const busy = useRef(false);

  const run = async (send: (signer: Signer) => Promise<Receipt<unknown>>) => {
    if (busy.current || !wallet) return;
    busy.current = true;
    setState({ status: "signing" });
    try {
      const { hash } = await send({
        address: wallet.address,
        async sign(transaction) {
          const signed = await wallet.sign(transaction);
          setState({ status: "sending" });
          return signed;
        },
      });
      setState({ status: "done", hash });
      onDone();
    } catch (error) {
      setState(
        error instanceof UnconfirmedError
          ? { status: "unconfirmed", hash: error.hash, validUntil: error.validUntil }
          : { status: "failed", message: explain(error) },
      );
    } finally {
      busy.current = false;
    }
  };

  /** Asks the network again about a transaction whose answer was lost. */
  const check = async () => {
    if (state.status !== "unconfirmed") return;
    const { hash, validUntil } = state;
    const outcome = await escrow.findOutcome(hash, validUntil);
    if (outcome === "unknown") return;
    if (outcome === "passed") {
      setState({ status: "done", hash });
      onDone();
      return;
    }
    setState({
      status: "failed",
      message: "The network confirms that this transaction did not pass: no money moved. You can try again.",
    });
  };

  return { state, run, check, reset: () => setState({ status: "idle" }) };
}

/** Follows the network's time from one reading of it, once a second while `active`. */
export function useLedgerClock(ledgerTime: number | undefined, active: boolean): number {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    setElapsed(0);
    if (!active) return;
    const start = performance.now();
    const timer = setInterval(
      () => setElapsed(Math.floor((performance.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [ledgerTime, active]);
  return (ledgerTime ?? 0) + elapsed;
}
