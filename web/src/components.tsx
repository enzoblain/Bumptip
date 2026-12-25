import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { NETWORK, transactionUrl } from "../../cli/src/core/deployments.ts";
import { explain, useWallet, type Loaded, type TransactionState } from "./hooks.ts";
import { COMPLETE_CLAIM } from "./recorded.ts";
import { formatRoute } from "./route.ts";
import { connectVarial, createThrowaway, type Wallet } from "./wallet.ts";

const CHECK_INTERVAL = 5000;
const UNITS = [
  { size: 86_400, unit: "day" },
  { size: 3600, unit: "hour" },
  { size: 60, unit: "minute" },
];

/** Writes a duration of the contract in words, such as `180 days`. */
export function inWords(seconds: number): string {
  const { size, unit } = UNITS.find((candidate) => seconds % candidate.size === 0) ?? UNITS.at(-1)!;
  const count = Math.round(seconds / size);
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** A moment, in the visitor's time zone. */
export function Time({ seconds }: { seconds: number }) {
  const date = new Date(seconds * 1000);
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleString("en", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "short",
      })}
    </time>
  );
}

/** A link that leaves the app. */
export function ExternalLink({
  href,
  standalone = false,
  children,
}: {
  href: string;
  /** For a link alone on its line, which needs a full-size touch target. */
  standalone?: boolean;
  children: ComponentChildren;
}) {
  return (
    <a href={href} class={standalone ? "standalone" : undefined} target="_blank" rel="noreferrer">
      {children}
      <span class="visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}

/** A link to a transaction in the explorer. */
export function TransactionLink({ hash, children }: { hash: string; children?: ComponentChildren }) {
  return <ExternalLink href={transactionUrl(hash)}>{children ?? "View transaction"}</ExternalLink>;
}

/** A whole Stellar address: people must be able to compare every character. */
export function FullAddress({ address }: { address: string }) {
  return (
    <ExternalLink href={`${NETWORK.explorerUrl}/account/${address}`}>
      <code>{address}</code>
    </ExternalLink>
  );
}

/** Shortens an address where it only serves as a reminder. */
export function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** A message next to what it is about. Errors are announced at once. */
export function Notice({
  tone,
  title,
  children,
}: {
  tone: "info" | "success" | "warning" | "error";
  title: string;
  children?: ComponentChildren;
}) {
  return (
    <div class={`notice ${tone}`} role={tone === "error" ? "alert" : undefined}>
      <p class="notice-title">{title}</p>
      {children}
    </div>
  );
}

/** What replaces a block that could not be read. */
export function LoadError({ title, source }: { title: string; source: Loaded<unknown> }) {
  return (
    <Notice tone="error" title={title}>
      <p>{source.error}</p>
      <button type="button" onClick={source.reload}>
        Try again
      </button>
    </Notice>
  );
}

/** Lines in place of a block that is being read. */
export function Skeleton({ lines, label }: { lines: number; label: string }) {
  return (
    <div class="skeleton" role="status">
      <span class="visually-hidden">{label}</span>
      {Array.from({ length: lines }, () => (
        <span />
      ))}
    </div>
  );
}

/** A title that takes the focus when it replaces another view. */
export function FocusedHeading({ children }: { children: ComponentChildren }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <h1 ref={heading} tabIndex={-1}>
      {children}
    </h1>
  );
}

/** A command to run in a terminal, with a button that copies it. */
export function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };
  return (
    <div class="command">
      <code>{text}</code>
      <button type="button" onClick={copy}>
        Copy command
      </button>
      <span role="status">
        {copied === "yes" && "Copied"}
        {copied === "no" && "The browser refused: select the text to copy it"}
      </span>
    </div>
  );
}

/**
 * Lets the visitor choose the account that signs, or shows the current one.
 *
 * @param paidBefore - when only an account that already paid is of use, not a new one.
 */
export function WalletPanel({ paidBefore = false }: { paidBefore?: boolean }) {
  const { wallet, setWallet } = useWallet();
  const [pending, setPending] = useState<Wallet["kind"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const shown = useRef(wallet);

  // The button that was pressed is gone once the account changes: without this,
  // a keyboard user would start again from the top of the page.
  useEffect(() => {
    if (shown.current !== wallet) panel.current?.focus();
    shown.current = wallet;
  }, [wallet]);

  const connect = async (kind: Wallet["kind"]) => {
    if (pending) return;
    setPending(kind);
    setError(null);
    try {
      setWallet(await (kind === "varial" ? connectVarial() : createThrowaway()));
    } catch (failure) {
      setError(explain(failure));
    } finally {
      setPending(null);
    }
  };

  if (wallet) {
    return (
      <div class="wallet" ref={panel} tabIndex={-1}>
        <p>
          {wallet.kind === "varial" ? "Varial, on testnet" : "Throwaway testnet account"}
        </p>
        <p>
          <FullAddress address={wallet.address} />
        </p>
        {wallet.kind === "throwaway" && (
          <p class="secondary">
            Its key is only in this page's memory. If you reload or close the page, you lose the
            account, and the right to take its payments back. It holds play money, worth nothing.
          </p>
        )}
        {wallet.kind === "varial" ? (
          <button type="button" onClick={() => setWallet(null)}>
            Disconnect account
          </button>
        ) : (
          <>
            <button type="button" onClick={() => confirmation.current?.showModal()}>
              Discard account
            </button>
            <dialog ref={confirmation} aria-labelledby="discard-title">
              <h2 id="discard-title">Discard account {shortAddress(wallet.address)}?</h2>
              <p>
                Its key is erased for good: nobody can take back what this account paid, or use the
                play money it has left.
              </p>
              <div class="actions">
                <button type="button" autofocus onClick={() => confirmation.current?.close()}>
                  Keep account
                </button>
                <button type="button" class="danger" onClick={() => setWallet(null)}>
                  Discard account
                </button>
              </div>
            </dialog>
          </>
        )}
      </div>
    );
  }
  return (
    <div class="wallet" ref={panel} tabIndex={-1}>
      <div class="choices">
        <div>
          <button type="button" aria-busy={pending === "varial"} onClick={() => connect("varial")}>
            {pending === "varial" ? "Waiting for Varial…" : "Connect Varial"}
          </button>
          <p class="secondary">The Stellar browser extension formerly called Freighter, set to testnet.</p>
        </div>
        {!paidBefore && (
          <div>
            <button
              type="button"
              aria-busy={pending === "throwaway"}
              onClick={() => connect("throwaway")}
            >
              {pending === "throwaway" ? "Creating the account…" : "Create a throwaway account"}
            </button>
            <p class="secondary">
              No extension needed: this page creates a testnet account with 10,000 XLM of play
              money, worth nothing. Its key stays in the page's memory until you reload.
            </p>
          </div>
        )}
      </div>
      {error && (
        <Notice tone="error" title="No account connected">
          <p>{error}</p>
        </Notice>
      )}
    </div>
  );
}

/** Says where a transaction is, until its result is known. */
export function TransactionProgress({
  state,
  check,
}: {
  state: TransactionState;
  check(): Promise<void>;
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
            this browser noted about it was altered. Look at it before you pay again:{" "}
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

/** Shows a visitor how a payment ends, long before a real claim gets there. */
export function CompleteClaimLink() {
  const href = formatRoute({ testData: true, page: "package", name: COMPLETE_CLAIM });
  return (
    <p>
      <a class="standalone" href={href}>See how it ends: a complete claim, made with test data</a>
    </p>
  );
}
