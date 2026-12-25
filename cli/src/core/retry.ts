import { ConnectionError } from "./user-error.ts";

const RETRY_DELAYS = [500, 1500, 4000];

/**
 * Reads something again when no answer came: public servers refuse requests
 * for a moment when they get too many. A call of `Escrow` that sends is safe to
 * repeat too: it only throws a ConnectionError when nothing was sent.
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
