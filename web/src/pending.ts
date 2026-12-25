import type { SignedTransaction } from "../../cli/src/core/escrow.ts";
import { UserError } from "../../cli/src/core/user-error.ts";

/** A signed payment whose result was not shown to the visitor yet. */
export interface PendingPayment extends SignedTransaction {
  /** The amount and its token, such as `10 XLM`. */
  total: string;
  packages: string[];
}

/** The part of `localStorage` that is used; tests replace it. */
export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * Remembers the payment under way, one per contract, until its result is
 * shown. Every tab of the browser shares it, so that none offers to pay again
 * meanwhile. Never holds a key.
 */
export class PendingPayments {
  readonly #key: string;
  readonly #store: () => Store;
  readonly #listeners = new Set<() => void>();
  /** Stands in for the store when it is blocked or full: other pages of this tab still see it. */
  #memory: PendingPayment | null = null;

  /** @param store - a function, because reading `localStorage` itself fails when it is blocked. */
  constructor(name: string, store: () => Store = () => localStorage) {
    this.#key = `bumptip:${name}`;
    this.#store = store;
  }

  /** Returns the payment under way, if any. */
  get(): PendingPayment | null {
    if (this.#memory) return this.#memory;
    try {
      return readPending(JSON.parse(this.#store().getItem(this.#key) ?? "null"));
    } catch {
      return null;
    }
  }

  /**
   * Records a payment that is about to be sent.
   *
   * @throws UserError if another one has no known result: this one must not be sent.
   */
  add(payment: PendingPayment): void {
    if (this.get()) {
      throw new UserError(
        "Another payment from this browser is still waiting for its result. This one was not sent.",
      );
    }
    try {
      this.#store().setItem(this.#key, JSON.stringify(payment));
    } catch {
      this.#memory = payment;
    }
    for (const listener of this.#listeners) listener();
  }

  /** Forgets a payment once its result was shown. Leaves any other one. */
  settle(hash: string): void {
    if (this.get()?.hash !== hash) return;
    this.#memory = null;
    try {
      this.#store().removeItem(this.#key);
    } catch {
      // Blocked: it was only in memory.
    }
  }

  /** Calls `listener` when a payment starts, here or in another tab. Returns how to stop. */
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

/** Other sites of the same host share the storage: what is there may be anything. */
function readPending(value: unknown): PendingPayment | null {
  if (typeof value !== "object" || value === null) return null;
  const { hash, validUntil, total, packages } = value as Record<string, unknown>;
  const isValid =
    typeof hash === "string" &&
    /^[0-9a-f]{64}$/.test(hash) &&
    Number.isSafeInteger(validUntil) &&
    typeof total === "string" &&
    Array.isArray(packages) &&
    packages.length > 0 &&
    packages.every((name) => typeof name === "string");
  return isValid ? (value as PendingPayment) : null;
}
