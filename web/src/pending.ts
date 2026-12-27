import { isRecord } from "bumptip/core/json.ts";
import type { SignedTransaction } from "bumptip/core/signer.ts";
import { UserError } from "bumptip/core/user-error.ts";

/** What every key starts with: other sites of the same host share the storage. */
export const STORAGE_PREFIX = "bumptip:";

/** A signed payment, refund or release whose result was not shown to the visitor yet. */
export interface PendingTransaction extends SignedTransaction {
  /** The amount and its token, such as `10 XLM`. */
  total: string;
  packages: string[];
}

/** The part of the browser's locks that is used; tests replace it. */
export type Locks = Pick<LockManager, "request">;

/** The part of `localStorage` that is used; tests replace it. */
export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * Remembers the transaction under way, one per name, until its result is
 * shown. Every tab of the browser shares it, so that none offers to send it
 * again meanwhile. Never holds a key.
 */
export class PendingTransactions {
  readonly #key: string;
  readonly #store: () => Store;
  readonly #listeners = new Set<() => void>();
  /** Stands in for the store when it is blocked or full: other pages of this tab still see it. */
  #memory: PendingTransaction | null = null;

  readonly #locks: Locks | undefined;

  /**
   * @param store - a function, because reading `localStorage` itself fails when it is blocked.
   * @param locks - undefined where the browser has none, such as on a page without HTTPS.
   */
  constructor(
    name: string,
    store: () => Store = () => localStorage,
    locks: Locks | undefined = globalThis.navigator?.locks,
  ) {
    this.#key = `${STORAGE_PREFIX}${name}`;
    this.#store = store;
    this.#locks = locks;
  }

  /**
   * Runs `pay` while no other tab can: two tabs could otherwise both find that
   * no payment is under way. Without locks, only {@link add} stands between them.
   *
   * @throws UserError if another tab is paying: `pay` was not run.
   */
  async exclusively(pay: () => Promise<void>): Promise<void> {
    let asked = false;
    try {
      await this.#locks?.request(this.#key, { ifAvailable: true }, async (lock) => {
        asked = true;
        if (!lock) {
          throw new UserError(
            "A payment is already waiting for a signature in this browser. Nothing was sent from here: finish or decline that one, then try again.",
          );
        }
        await pay();
      });
    } catch (error) {
      if (asked) throw error;
      // The browser refuses locks here, as it does when storage is blocked.
    }
    if (!asked) await pay();
  }

  /** Returns the transaction under way, if any. */
  get(): PendingTransaction | null {
    if (this.#memory) return this.#memory;
    try {
      return readPending(JSON.parse(this.#store().getItem(this.#key) ?? "null"));
    } catch {
      return null;
    }
  }

  /**
   * Records a transaction that is about to be sent.
   *
   * @throws UserError if another one has no known result: this one must not be sent.
   */
  add(transaction: PendingTransaction): void {
    if (this.get()) {
      throw new UserError(
        "Another payment from this browser is still waiting for its result. This one was not sent.",
      );
    }
    try {
      this.#store().setItem(this.#key, JSON.stringify(transaction));
    } catch {
      this.#memory = transaction;
    }
    for (const listener of this.#listeners) listener();
  }

  /** Forgets a transaction once its result was shown. Leaves any other one. */
  settle(hash: string): void {
    if (this.get()?.hash !== hash) return;
    this.#memory = null;
    try {
      this.#store().removeItem(this.#key);
    } catch {
      // Blocked: it was only in memory.
    }
  }

  /** Calls `listener` when a transaction starts, here or in another tab. Returns how to stop. */
  watch(listener: () => void): () => void {
    const onStorage = ({ key }: StorageEvent) => {
      if (key === this.#key) listener();
    };
    this.#listeners.add(listener);
    addEventListener("storage", onStorage);
    return () => {
      this.#listeners.delete(listener);
      removeEventListener("storage", onStorage);
    };
  }
}

/**
 * Other sites of the same host share the storage: what is there may be
 * anything. An impossible expiry is not refused here, since this computer's
 * clock may be the one that is wrong: `Escrow.findOutcome` compares it with
 * the network's time.
 */
function readPending(value: unknown): PendingTransaction | null {
  if (!isRecord(value)) return null;
  const { hash, validUntil, total, packages } = value;
  const isValid =
    typeof hash === "string" &&
    /^[0-9a-f]{64}$/.test(hash) &&
    Number.isSafeInteger(validUntil) &&
    typeof total === "string" &&
    Array.isArray(packages) &&
    packages.length > 0 &&
    packages.every((name) => typeof name === "string");
  return isValid ? (value as unknown as PendingTransaction) : null;
}
