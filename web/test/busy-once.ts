import { ConnectionError } from "bumptip/core/user-error.ts";

/** A server that is busy the first time, then gives `answer`: what is read through `retry` never shows it. */
export function busyOnce<Asked extends unknown[], T>(answer: (...asked: Asked) => Promise<T>) {
  let isBusy = true;
  return async (...asked: Asked): Promise<T> => {
    if (!isBusy) return answer(...asked);
    isBusy = false;
    throw new ConnectionError("Testnet is busy.");
  };
}
