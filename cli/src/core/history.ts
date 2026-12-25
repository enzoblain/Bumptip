import { nativeToScVal, scValToNative } from "@stellar/stellar-sdk/base";
import type { Api, Server } from "@stellar/stellar-sdk/rpc";
import type { Connection } from "./connection.ts";
import { readClaim, text, type RawClaim } from "./contract-values.ts";
import { UserError } from "./user-error.ts";

/** Servers read about 10,000 ledgers per request and keep about 121,000: this leaves room for busy packages. */
const MAX_PAGES = 30;
/** In ledgers. The oldest one may be dropped before the request that names it arrives. */
const START_MARGIN = 20;

/** Something that happened to a package in the contract. */
export type PackageEvent = { hash: string; time: number } & (
  | { type: "funded" | "refunded"; payer: string; token: string; amount: bigint }
  | { type: "claimed"; sequence: number; payout: string; releaseAt: number }
  | { type: "released"; payout: string; token: string; amount: bigint }
);

/** The events a server still has: it forgets them after a few days. */
export interface History {
  /** Unix time in seconds of the oldest ledger the server knows. */
  since: number;
  /** Newest first. */
  events: PackageEvent[];
}

/** Reads what happened to a package, as far back as the server remembers. */
export async function readHistory(
  connection: Connection,
  contractId: string,
  name: string,
): Promise<History> {
  const topics = [["claimed"], ["released"], ["funded", "*"], ["refunded", "*"]].map(
    ([event, ...rest]) => [
      nativeToScVal(event, { type: "symbol" }).toXDR("base64"),
      text(name).toXDR("base64"),
      ...rest,
    ],
  );
  const { since, events } = await listEvents(
    (request) => connection.ask(request),
    { type: "contract", contractIds: [contractId], topics },
    MAX_PAGES,
    new UserError("This package has too much recent activity to list here."),
  );
  return { since, events: events.map(readEvent).reverse() };
}

/**
 * Reads every event a server still has, page by page.
 *
 * @param ask - sends one request to the server.
 * @param tooMany - thrown when the events do not fit in `maxPages`.
 * @returns the events, oldest first, and the Unix time in seconds since when the server has them.
 */
export async function listEvents(
  ask: <T>(request: (server: Server) => Promise<T>) => Promise<T>,
  filter: Api.EventFilter,
  maxPages: number,
  tooMany: Error,
): Promise<{ since: number; events: Api.EventResponse[] }> {
  const filters = [filter];
  const { oldestLedger } = await ask((server) => server.getHealth());
  let page = await ask((server) =>
    server.getEvents({ filters, startLedger: oldestLedger + START_MARGIN }),
  );
  const since = Number(page.oldestLedgerCloseTime);
  const events = [...page.events];
  for (let count = 1; ledgerOf(page.cursor) < page.latestLedger; count++) {
    if (count === maxPages) throw tooMany;
    const { cursor } = page;
    page = await ask((server) => server.getEvents({ filters, cursor }));
    events.push(...page.events);
  }
  return { since, events };
}

/** A cursor starts with a number whose upper 32 bits are a ledger. */
function ledgerOf(cursor: string): number {
  return Number(BigInt(cursor.split("-")[0]!) >> 32n);
}

function readEvent({ topic, value, txHash, ledgerClosedAt }: Api.EventResponse): PackageEvent {
  const [type, , payer] = topic.map((entry) => scValToNative(entry) as string);
  const base = { hash: txHash, time: Math.floor(Date.parse(ledgerClosedAt) / 1000) };
  const data = scValToNative(value) as RawClaim & { token: string; amount: bigint };
  switch (type) {
    case "claimed":
      return { ...base, type, ...readClaim(data) };
    case "released":
      return { ...base, type, payout: data.payout, token: data.token, amount: data.amount };
    case "funded":
    case "refunded":
      return { ...base, type, payer: payer!, token: data.token, amount: data.amount };
    default:
      throw new Error(`Unexpected contract event: ${type}`);
  }
}
