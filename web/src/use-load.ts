import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { explain } from "./explain.ts";
import { LatestRequest } from "./latest-request.ts";

/** Something read from a server. Older data stays while it is read again. */
export interface Loaded<T> {
  data?: T;
  error?: string;
  loading: boolean;
  reload(): void;
}

/** Reads something when the page opens and each time a dependency changes. */
export function useLoad<T>(read: () => Promise<T>, dependencies: unknown[]): Loaded<T> {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({
    loading: true,
  });
  const requests = useRef(new LatestRequest()).current;
  const load = useCallback(async () => {
    const isLatest = requests.start();
    setState(({ data }) => ({ data, loading: true }));
    let result: { data?: T; error?: string };
    try {
      result = { data: await read() };
    } catch (error) {
      result = { error: explain(error) };
    }
    // An answer that comes after a newer request is dropped.
    if (isLatest()) setState(({ data }) => ({ data, ...result, loading: false }));
  }, dependencies);
  useEffect(() => {
    void load();
    return () => requests.cancel();
  }, [load]);
  return { ...state, reload: load };
}
