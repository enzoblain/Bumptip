import { isAccountAddress } from "../../cli/src/core/claim-version.ts";
import { TOKENS, type Token } from "../../cli/src/core/deployments.ts";
import type { Mode } from "./mode.ts";
import { PendingTransactions, STORAGE_PREFIX } from "./pending.ts";

/** A package's money in one token, in one of the two contracts. */
export interface Pot {
  mode: Pick<Mode, "testData">;
  /** The package. */
  name: string;
  token: Token;
}

/** Shared by every component: when storage is blocked, what is pending is only known here. */
const known = new Map<string, PendingTransactions>();
const listeners = new Set<() => void>();

/** Remembers the refund that one account asked for: another account has its own money there. */
export function pendingRefund({ mode, name, token }: Pot, account: string): PendingTransactions {
  return find(`${refundsOf(mode, name)}${token.contractId}:${account}`);
}

/** Remembers the release of a pot, whoever sent it: it empties the pot for everyone. */
export function pendingRelease({ mode, name, token }: Pot): PendingTransactions {
  return find(`${prefix(mode)}release:${name}:${token.contractId}`);
}

/** Lists the refunds of a package that have no known result, whatever the account: a reload disconnects it. */
export function listPendingRefunds(
  mode: Pot["mode"],
  name: string,
): { token: Token; account: string }[] {
  const start = refundsOf(mode, name);
  return [...new Set([...known.keys(), ...storedNames()])].flatMap((key) => {
    if (!key.startsWith(start)) return [];
    const [contractId, account = ""] = key.slice(start.length).split(":");
    const token = TOKENS.find((candidate) => candidate.contractId === contractId);
    // Other sites of the same host share the storage: what is there may be anything.
    return token && isAccountAddress(account) && find(key).get() ? [{ token, account }] : [];
  });
}

/**
 * Calls `listener` when {@link listPendingRefunds} may have changed, from here
 * or from another tab: a refund can be approved after its account was
 * disconnected. Returns how to stop.
 */
export function watchPendingRefunds(listener: () => void): () => void {
  listeners.add(listener);
  addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    removeEventListener("storage", listener);
  };
}

/** No package name holds a colon. */
const prefix = ({ testData }: Pot["mode"]) => `${testData ? "test-" : ""}pending:`;
const refundsOf = (mode: Pot["mode"], name: string) => `${prefix(mode)}refund:${name}:`;

function find(key: string): PendingTransactions {
  const existing = known.get(key);
  if (existing) return existing;
  const pending = new PendingTransactions(key);
  known.set(key, pending);
  // Kept as long as the tab, as `known` is.
  pending.watch(() => listeners.forEach((listener) => listener()));
  return pending;
}

function storedNames(): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "")
      .filter((key) => key.startsWith(STORAGE_PREFIX))
      .map((key) => key.slice(STORAGE_PREFIX.length));
  } catch {
    return [];
  }
}
