import {
  Address,
  Contract,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk/base";
import type { Api } from "@stellar/stellar-sdk/rpc";
import { fromHex, utf8 } from "../../cli/src/core/bytes.ts";
import { TOKENS } from "../../cli/src/core/deployments.ts";
import type { Testnet } from "../testnet/client.ts";

/** Servers read about 10,000 ledgers per request and keep about 121,000. */
const MAX_PAGES = 100;

/** Something the network keeps for a limited time. */
export interface Entry {
  label: string;
  key: xdr.LedgerKey;
}

/** A package that was paid, claimed or refunded, with what its entries are named after. */
interface Activity {
  name: string;
  token?: string;
  payer?: string;
}

/** Lists the entries of a contract itself: its instance, with its configuration, and its code. */
export function contractEntries(label: string, contractId: string, wasmHash: string): Entry[] {
  return [
    { label: `${label}: instance`, key: new Contract(contractId).getFootprint() },
    {
      label: `${label}: code`,
      key: xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: fromHex(wasmHash) })),
    },
  ];
}

/** Reads the hash of the code a contract runs. */
export async function readWasmHash(testnet: Testnet, contractId: string): Promise<string> {
  const { entries } = await testnet.read(() =>
    testnet.server.getLedgerEntries(new Contract(contractId).getFootprint()),
  );
  const hash = /"wasm":"([0-9a-f]{64})"/.exec(JSON.stringify(entries[0]?.val ?? null))?.[1];
  if (!hash) throw new Error(`${contractId} has no code on testnet: it was archived, or testnet was reset`);
  return hash;
}

/** Finds the packages an escrow holds something about, as far back as the server keeps events. */
export async function findActivity(testnet: Testnet, contractId: string): Promise<Activity[]> {
  const filters: Api.EventFilter[] = [{ type: "contract", contractIds: [contractId] }];
  const { oldestLedger } = await testnet.read(() => testnet.server.getHealth());
  // The oldest ledger may be dropped before the request arrives.
  let page = await testnet.read(() =>
    testnet.server.getEvents({ filters, startLedger: oldestLedger + 20 }),
  );
  const found: Activity[] = [];
  for (let count = 1; ; count++) {
    for (const { topic, value } of page.events) {
      const [type, name, payer] = topic.map((entry) => scValToNative(entry) as string);
      if (type === "key_announced") continue;
      const { token } = scValToNative(value) as { token?: string };
      found.push({ name: name!, token, payer });
    }
    // A cursor starts with a number whose upper 32 bits are a ledger.
    if (Number(BigInt(page.cursor.split("-")[0]!) >> 32n) >= page.latestLedger) return found;
    if (count === MAX_PAGES) throw new Error(`${contractId} has too many events to list`);
    const { cursor } = page;
    page = await testnet.read(() => testnet.server.getEvents({ filters, cursor }));
  }
}

/** Lists the entries an escrow stores about packages: see `DataKey` in soroban/src/storage.rs. */
export async function packageEntries(
  label: string,
  contractId: string,
  activity: Activity[],
): Promise<Entry[]> {
  const entries = new Map<string, Entry>();
  const add = (what: string, key: xdr.LedgerKey) =>
    entries.set(key.toXDR("base64"), { label: `${label}: ${what}`, key });
  for (const { name, token, payer } of activity) {
    const id = nativeToScVal(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(name))));
    add(`claim of ${name}`, dataKey(contractId, "Claim", id));
    if (!token) continue;
    const asset = new Address(token).toScVal();
    add(`money of ${name}`, dataKey(contractId, "Pot", id, asset));
    // The token contract keeps the escrow's balance for a shorter time than the escrow keeps its own entries.
    const symbol = TOKENS.find(({ contractId: known }) => known === token)?.symbol ?? token;
    add(`${symbol} balance`, dataKey(token, "Balance", new Address(contractId).toScVal()));
    if (payer) {
      add(`deposit for ${name}`, dataKey(contractId, "Deposit", id, asset, new Address(payer).toScVal()));
    }
  }
  return [...entries.values()];
}

function dataKey(contractId: string, name: string, ...fields: xdr.ScVal[]): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contractId).toScAddress(),
      key: xdr.ScVal.scvVec([nativeToScVal(name, { type: "symbol" }), ...fields]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}
