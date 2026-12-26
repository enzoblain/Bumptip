import { useEffect, useRef, useState } from "preact/hooks";
import { explain, useWallet, type TransactionState } from "../hooks.ts";
import { TransactionLink } from "./links.tsx";
import { Notice } from "./notice.tsx";

const CHECK_INTERVAL = 5000;

/** Says where a transaction is, until its result is known. */
export function TransactionProgress({
  state,
  check,
  again = "pay again",
}: {
  state: TransactionState;
  check(): Promise<void>;
  /** What the visitor should not do too soon. */
  again?: string;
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
      {state.status === "unconfirmed" && <Unconfirmed hash={state.hash} check={check} />}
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
  return (
    <>
      <TransactionProgress state={state} check={check} again="try again" />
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

function Unconfirmed({ hash, check }: { hash: string; check(): Promise<void> }) {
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
    <Notice tone="warning" title="Sent, but not confirmed yet">
      <p>
        The transaction may have passed. Do not send it again: this page asks testnet every few
        seconds, and it is settled one way or the other within 3 minutes.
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
