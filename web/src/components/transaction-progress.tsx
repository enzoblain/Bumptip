import type { Ref } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { TRANSACTION_TIMEOUT } from "../../../cli/src/core/transactions.ts";
import { explain } from "../explain.ts";
import { isUnderWay, type TransactionState } from "../use-transaction.ts";
import { useWallet } from "../wallet-context.ts";
import { TransactionLink } from "./links.tsx";
import { Notice } from "./notice.tsx";
import { inWords } from "./time.tsx";

const CHECK_INTERVAL = 5000;

/** Says where a transaction is, until its result is known. */
export function TransactionProgress({
  state,
  check,
  again = "pay again",
  panel,
}: {
  state: TransactionState;
  check(): Promise<void>;
  /** What the visitor should not do too soon. */
  again?: string;
  /** Reaches the message shown while the result is not known. */
  panel?: Ref<HTMLDivElement>;
}) {
  const { wallet } = useWallet();
  return (
    <>
      <p role="status" class="progress">
        {state.status === "signing" &&
          (wallet?.kind === "varial"
            ? "Preparing the transaction. Approve it in Varial when it asks."
            : "Preparing the transaction…")}
        {state.status === "sending" && "Sent to testnet. Waiting for its confirmation…"}
      </p>
      {state.status === "failed" && (
        <Notice tone="error" title="The transaction did not go through">
          <p>{state.message}</p>
        </Notice>
      )}
      {state.status === "unconfirmed" && <Unconfirmed hash={state.hash} check={check} panel={panel} />}
      {state.status === "forgotten" && (
        <Notice tone="warning" title="Nobody can tell from here whether it passed">
          <p>
            Testnet servers have no trace of it. They only keep transactions for a few days, or what
            this browser noted about it was altered. Look at it before you {again}:{" "}
            <TransactionLink hash={state.hash} />
          </p>
        </Notice>
      )}
    </>
  );
}

/** {@link TransactionProgress}, then a message once the transaction passed. */
export function TransactionResult({
  state,
  check,
  done,
}: {
  state: TransactionState;
  check(): Promise<void>;
  /** What the visitor obtained. */
  done: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const previous = useRef(state);
  useEffect(() => {
    const wasUnderWay = isUnderWay(previous.current);
    previous.current = state;
    // The button that was pressed is gone, and the focus with it. Not when the visitor moved on.
    if (wasUnderWay && state.status === "unconfirmed" && document.activeElement === document.body) {
      panel.current?.focus();
    }
  }, [state.status]);
  return (
    <>
      <TransactionProgress state={state} check={check} again="try again" panel={panel} />
      {state.status === "done" && (
        <Notice tone="success" title={done}>
          <p>
            <TransactionLink hash={state.hash} />
          </p>
        </Notice>
      )}
    </>
  );
}

function Unconfirmed({
  hash,
  check,
  panel,
}: {
  hash: string;
  check(): Promise<void>;
  panel?: Ref<HTMLDivElement>;
}) {
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(check);
  latest.current = check;
  const ask = async () => {
    try {
      await latest.current();
      setError(null);
    } catch (failure) {
      setError(explain(failure));
    }
  };
  useEffect(() => {
    void ask();
    const timer = setInterval(ask, CHECK_INTERVAL);
    return () => clearInterval(timer);
  }, []);
  return (
    <Notice tone="warning" title="Sent, but not confirmed yet" panel={panel}>
      <p>
        The transaction may have passed. Do not send it again: this page asks testnet every few
        seconds, and it is settled one way or the other within{" "}
        {inWords(TRANSACTION_TIMEOUT)}.
      </p>
      <p>
        Transaction <TransactionLink hash={hash}><code>{hash}</code></TransactionLink>
      </p>
      {error && <p>{error}</p>}
      <button type="button" onClick={ask}>
        Check again
      </button>
    </Notice>
  );
}
