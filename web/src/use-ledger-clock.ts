import { useEffect, useRef, useState } from "preact/hooks";

/**
 * Follows the network's time, once a second, from the latest reading of it.
 * Never goes back: the last ledger closed a few seconds before it is read, and
 * what a date just allowed would disappear.
 *
 * @param ledgerTime - undefined until it is read; the clock then says 0.
 */
export function useLedgerClock(ledgerTime: number | undefined): number {
  const [, tick] = useState(0);
  const start = useRef({ time: 0, at: performance.now() }).current;
  const isRead = ledgerTime !== undefined;
  useEffect(() => {
    if (!isRead) return;
    const timer = setInterval(() => tick((count) => count + 1), 1000);
    return () => clearInterval(timer);
  }, [isRead]);
  if (!isRead) return 0;
  const passed = Math.floor((performance.now() - start.at) / 1000);
  if (ledgerTime > start.time + passed) {
    Object.assign(start, { time: ledgerTime, at: performance.now() });
    return ledgerTime;
  }
  return start.time + passed;
}
