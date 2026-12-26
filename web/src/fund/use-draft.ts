import { useEffect, useState } from "preact/hooks";
import { XLM } from "../../../cli/src/core/deployments.ts";
import { loadDraft, saveDraft, type Draft } from "../storage.ts";

const DEFAULT_AMOUNT = "10";

/**
 * What the visitor typed on the pay page, found again after a reload.
 *
 * @param isKept - false on the page of one package, which leaves the stored draft as it is.
 */
export function useDraft(testData: boolean, isKept: boolean) {
  const key = `${testData ? "test-" : ""}draft`;
  const [draft, setDraft] = useState<Draft>(
    () => loadDraft(key) ?? { text: "", amount: DEFAULT_AMOUNT, symbol: XLM.symbol },
  );
  useEffect(() => {
    if (isKept) saveDraft(key, draft);
  }, [draft]);
  const changeDraft = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));
  return [draft, changeDraft] as const;
}
