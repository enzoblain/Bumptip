/**
 * Shows until when testnet keeps the contracts of contracts/deployments.json
 * and what they store, and extends that to the longest the network allows.
 *
 * Usage: npm run lifetimes [-- --extend]
 *
 * `--extend` sends transactions, signed as the CLI does (docs/cli.md). Any
 * account can extend an entry: it only pays the fee.
 */
import { parseArgs } from "node:util";
import { Operation, SorobanDataBuilder, xdr } from "@stellar/stellar-sdk/base";
import {
  NPM_DEPLOYMENT,
  SIGNATURE_CHECK,
  TEST_DEPLOYMENT,
  transactionUrl,
} from "../../cli/src/core/deployments.ts";
import { formatTime } from "../../cli/src/core/format.ts";
import { readLedgerTime } from "../../cli/src/core/ledger.ts";
import { UserError } from "../../cli/src/core/user-error.ts";
import { loadSigner } from "../../cli/src/signer.ts";
import { Testnet } from "../testnet/client.ts";
import { runScript } from "../testnet/script.ts";
import {
  contractEntries,
  findActivity,
  packageEntries,
  readWasmHash,
  type Entry,
} from "./entries.ts";

/** In seconds, on average. */
const LEDGER_TIME = 5;
/** The server takes 200 keys per request; a transaction takes 400 entries. */
const BATCH = 100;
/** Entries this close to the maximum, in ledgers, are left alone: about a day. */
const SLACK = 17_280;
const ESCROWS = [
  { label: "npm escrow", contractId: NPM_DEPLOYMENT.contractId },
  { label: "test escrow", contractId: TEST_DEPLOYMENT.contractId },
];

async function listEntries(testnet: Testnet): Promise<Entry[]> {
  const lists = await Promise.all([
    ...[...ESCROWS, { label: "signature check", ...SIGNATURE_CHECK }].map(async ({ label, contractId }) =>
      contractEntries(label, contractId, await readWasmHash(testnet, contractId)),
    ),
    ...ESCROWS.map(async ({ label, contractId }) =>
      packageEntries(label, contractId, await findActivity(testnet, contractId)),
    ),
  ]);
  // Both escrows run the same code, and the server refuses a key given twice.
  return [...new Map(lists.flat().map((entry) => [entry.key.toXDR("base64"), entry])).values()];
}

/** Reads how many ledgers each entry has left. Entries that do not exist are dropped. */
async function readLifetimes(testnet: Testnet, entries: Entry[]): Promise<{ entry: Entry; left: number }[]> {
  const found: { entry: Entry; left: number }[] = [];
  for (const batch of inBatches(entries)) {
    const answer = await testnet.read((server) =>
      server.getLedgerEntries(...batch.map(({ key }) => key)),
    );
    const byKey = new Map(batch.map((entry) => [entry.key.toXDR("base64"), entry]));
    for (const { key, liveUntilLedgerSeq } of answer.entries) {
      const entry = byKey.get(key.toXDR("base64"));
      if (entry && liveUntilLedgerSeq !== undefined) {
        found.push({ entry, left: liveUntilLedgerSeq - answer.latestLedger });
      }
    }
  }
  return found.sort((a, b) => a.left - b.left);
}

/** Reads the longest lifetime the network gives, in ledgers. */
async function readMaximum(testnet: Testnet): Promise<number> {
  const key = xdr.LedgerKey.configSetting(
    new xdr.LedgerKeyConfigSetting({ configSettingId: xdr.ConfigSettingId.configSettingStateArchival }),
  );
  const { entries } = await testnet.read((server) => server.getLedgerEntries(key));
  const maximum = /"max_entry_ttl":(\d+)/.exec(JSON.stringify(entries[0]?.val ?? null))?.[1];
  if (!maximum) throw new Error("The network did not tell its longest lifetime");
  // The current ledger counts.
  return Number(maximum) - 1;
}

function inBatches<T>(items: T[]): T[][] {
  return Array.from({ length: Math.ceil(items.length / BATCH) }, (_, index) =>
    items.slice(index * BATCH, (index + 1) * BATCH),
  );
}

/** @param now - the network's time, in Unix seconds. */
function describe(left: number, now: number): string {
  const end = now + left * LEDGER_TIME;
  return `${formatTime(end).slice(0, 10)}, in ${Math.floor((left * LEDGER_TIME) / 86_400)} days`;
}

async function extend(
  testnet: Testnet,
  entries: Entry[],
  maximum: number,
  sent: string[],
): Promise<void> {
  const signer = await loadSigner(process.env);
  for (const batch of inBatches(entries)) {
    const resources = new SorobanDataBuilder().setReadOnly(batch.map(({ key }) => key)).build();
    const prepared = await testnet.simulate(
      signer.address,
      Operation.extendFootprintTtl({ extendTo: maximum }),
      resources,
    );
    if (prepared.error !== null) throw new UserError(`Testnet refused the extension: ${prepared.error}`);
    const { hash, passed } = await testnet.submit(signer, prepared.transaction);
    sent.push(hash);
    if (!passed) throw new UserError(`The extension failed: ${transactionUrl(hash)}`);
    console.log(`Extended ${batch.length} entries: ${transactionUrl(hash)}`);
  }
}

/** Tells whether to extend. A misspelled option stops the script: it would only show the dates, as if all was done. */
function readOptions(): boolean {
  try {
    return parseArgs({ options: { extend: { type: "boolean", default: false } } }).values.extend;
  } catch {
    throw new UserError("The only option is `--extend`. Usage: npm run lifetimes [-- --extend]");
  }
}

await runScript(async (rpcUrl, sent) => {
  const isExtending = readOptions();
  const testnet = new Testnet(rpcUrl);
  const [entries, maximum] = await Promise.all([listEntries(testnet), readMaximum(testnet)]);
  let lifetimes = await readLifetimes(testnet, entries);
  if (isExtending) {
    const short = lifetimes.filter(({ left }) => left < maximum - SLACK).map(({ entry }) => entry);
    if (short.length === 0) console.log("Everything already has the longest lifetime: nothing to extend.");
    else await extend(testnet, short, maximum, sent);
    lifetimes = await readLifetimes(testnet, entries);
  }
  const now = await testnet.read(readLedgerTime);
  console.log(`\nThe network keeps an entry until ${describe(maximum, now)}, at most.\n`);
  // Packages come and go: only the first to expire matters.
  const contracts = lifetimes.filter(({ entry }) => /(instance|code|balance)$/.test(entry.label));
  for (const { entry, left } of contracts) console.log(`${entry.label.padEnd(28)}${describe(left, now)}`);
  const packages = lifetimes.filter((lifetime) => !contracts.includes(lifetime));
  if (packages[0]) {
    console.log(`${`${packages.length} package entries`.padEnd(28)}${describe(packages[0].left, now)}, for the first to expire`);
  }
  console.log("\nDates assume a ledger every 5 seconds. A testnet reset erases everything before them.");
});
