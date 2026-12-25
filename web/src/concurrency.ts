import { ConnectionError } from "../../cli/src/core/user-error.ts";

const RETRY_DELAYS = [500, 1500, 4000];

/**
 * Reads something again when no answer came: public servers refuse requests
 * for a moment when they get too many. Never use it to send a transaction.
 */
export async function retry<T>(
  read: () => Promise<T>,
  delays: readonly number[] = RETRY_DELAYS,
): Promise<T> {
  for (const delay of delays) {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof ConnectionError)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return read();
}

/** Applies `work` to every item, a few at a time, and keeps their order. */
export async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]!);
      }
    }),
  );
  return results;
}
