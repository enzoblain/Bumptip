import { TRANSACTION_TIMEOUT, type SignedTransaction } from "../../cli/src/core/escrow.ts";
import { UserError } from "../../cli/src/core/user-error.ts";

/** A signed payment whose result was not shown to the visitor yet. */
export interface PendingPayment extends SignedTransaction {
  /** The amount and its token, such as `10 XLM`. */
  total: string;
  packages: string[];
}

/** In seconds. How far this computer's clock may have been set back since the payment. */
const CLOCK_MARGIN = 300;

/** The part of the browser's locks that is used; tests replace it. */
export type Locks = Pick<LockManager, "request">;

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
    this.#key = `bumptip:${name}`;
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
            "Another tab of this browser is paying. Nothing was sent from here: finish or close that tab, then try again.",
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
    // No payment is valid for longer. Such an entry could never be settled, and
    // would keep the page from paying for good.
    (validUntil as number) <= Date.now() / 1000 + TRANSACTION_TIMEOUT + CLOCK_MARGIN &&
    typeof total === "string" &&
    Array.isArray(packages) &&
    packages.length > 0 &&
    packages.every((name) => typeof name === "string");
  return isValid ? (value as PendingPayment) : null;
}
