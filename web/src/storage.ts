/** What the visitor typed on the pay page: kept until the tab is closed, so that a reload does not lose it. */
export interface Draft {
  text: string;
  amount: string;
  symbol: string;
}

/** Reads the stored draft; returns null when there is none or storage is blocked. */
export function loadDraft(key: string): Draft | null {
  try {
    return JSON.parse(sessionStorage.getItem(`bumptip:${key}`) ?? "null") as Draft | null;
  } catch {
    return null;
  }
}

/** Stores the draft. Without storage, a reload loses it. */
export function saveDraft(key: string, draft: Draft): void {
  try {
    sessionStorage.setItem(`bumptip:${key}`, JSON.stringify(draft));
  } catch {
    // Blocked or full: the page works without it.
  }
}
