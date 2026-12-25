/**
 * What the pay page keeps until the tab is closed, so that a reload loses
 * neither the visitor's input nor a payment whose result is unknown. Never a key.
 */
export interface Draft {
  text: string;
  amount: string;
  symbol: string;
}

/** A payment that was sent and not confirmed. */
export interface PendingPayment {
  hash: string;
  validUntil: number;
  /** The amount and packages, to say what passed. */
  total: string;
  packages: string[];
}

/** Reads a stored value; returns null when there is none or storage is blocked. */
export function load<T>(key: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(`bumptip:${key}`) ?? "null") as T | null;
  } catch {
    return null;
  }
}

/** Stores a value, or removes it when it is null. Without storage, a reload loses it. */
export function save(key: string, value: Draft | PendingPayment | null): void {
  try {
    if (value === null) sessionStorage.removeItem(`bumptip:${key}`);
    else sessionStorage.setItem(`bumptip:${key}`, JSON.stringify(value));
  } catch {
    // Blocked or full: the page works without it.
  }
}
