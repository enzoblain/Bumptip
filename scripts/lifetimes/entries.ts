import {
  Address,
  Contract,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk/base";
import { fromHex, utf8 } from "../../cli/src/core/bytes.ts";
import { TOKENS } from "../../cli/src/core/deployments.ts";
import { listEvents } from "../../cli/src/core/history.ts";
import type { Testnet } from "../testnet/client.ts";

/** More than the web app reads for one package: these are the events of all of them. */
const MAX_PAGES = 100;

/** Something the network keeps for a limited time. */
export interface Entry {
  /** What it belongs to: a contract as a whole, or one of the packages. */
  kind: "contract" | "package";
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
    { kind: "contract", label: `${label}: instance`, key: new Contract(contractId).getFootprint() },
    {
      kind: "contract",
      label: `${label}: code`,
      key: xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: fromHex(wasmHash) })),
    },
  ];
}

/** Reads the hash of the code a contract runs. */
export async function readWasmHash(testnet: Testnet, contractId: string): Promise<string> {
  const { entries } = await testnet.read((server) =>
    server.getLedgerEntries(new Contract(contractId).getFootprint()),
  );
  const hash = /"wasm":"([0-9a-f]{64})"/.exec(JSON.stringify(entries[0]?.val ?? null))?.[1];
  if (!hash) throw new Error(`${contractId} has no code on testnet: it was archived, or testnet was reset`);
  return hash;
}

/** Finds the packages an escrow holds something about, as far back as the server keeps events. */
export async function findActivity(testnet: Testnet, contractId: string): Promise<Activity[]> {
  const { events } = await listEvents(
    (request) => testnet.read(request),
    { type: "contract", contractIds: [contractId] },
    MAX_PAGES,
    new Error(`${contractId} has too many events to list`),
  );
  return events.flatMap(({ topic, value }) => {
    const [type, name, payer] = topic.map((entry) => scValToNative(entry) as string);
    if (type === "key_announced") return [];
    const { token } = scValToNative(value) as { token?: string };
    return [{ name: name!, token, payer }];
  });
}

/**
 * Lists the entries an escrow stores about packages, see `DataKey` in
 * soroban/src/storage.rs, and its balance of each token.
 */
export async function packageEntries(
  label: string,
  contractId: string,
  activity: Activity[],
): Promise<Entry[]> {
  const entries = new Map<string, Entry>();
  const add = (what: string, key: xdr.LedgerKey, kind: Entry["kind"] = "package") =>
    entries.set(key.toXDR("base64"), { kind, label: `${label}: ${what}`, key });
  // The token contracts keep the escrow's balance for a shorter time than the
  // escrow keeps its own entries, so it is listed even when no event names it.
  const symbols = new Map(TOKENS.map((token) => [token.contractId, token.symbol]));
  for (const token of new Set([...symbols.keys(), ...activity.flatMap((paid) => paid.token ?? [])])) {
    const balance = dataKey(token, "Balance", new Address(contractId).toScVal());
    add(`${symbols.get(token) ?? token} balance`, balance, "contract");
  }
  for (const { name, token, payer } of activity) {
    const id = nativeToScVal(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(name))));
    add(`claim of ${name}`, dataKey(contractId, "Claim", id));
    if (!token) continue;
    const asset = new Address(token).toScVal();
    add(`money of ${name}`, dataKey(contractId, "Pot", id, asset));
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
