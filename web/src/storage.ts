import { isRecord } from "../../cli/src/core/json.ts";
import { STORAGE_PREFIX } from "./pending.ts";

/** What the visitor typed on the pay page: kept until the tab is closed, so that a reload does not lose it. */
export interface Draft {
  text: string;
  amount: string;
  symbol: string;
}

/** Reads the stored draft; returns null when there is none, when it is not one, or when storage is blocked. */
export function loadDraft(key: string): Draft | null {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(`${STORAGE_PREFIX}${key}`) ?? "null");
    if (!isRecord(stored)) return null;
    const { text, amount, symbol } = stored;
    const isDraft = typeof text === "string" && typeof amount === "string" && typeof symbol === "string";
    return isDraft ? { text, amount, symbol } : null;
  } catch {
    return null;
  }
}

/** Stores the draft. Without storage, a reload loses it. */
export function saveDraft(key: string, draft: Draft): void {
  try {
    sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(draft));
  } catch {
    // Blocked or full: the page works without it.
  }
}
