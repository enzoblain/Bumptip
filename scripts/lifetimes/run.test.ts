/** `npm run lifetimes` as a whole: `--extend` sends transactions, and nothing else may. */
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Address, Contract, nativeToScVal, TransactionBuilder, xdr } from "@stellar/stellar-sdk/base";
import { toHex } from "../../cli/src/core/bytes.ts";
import { NETWORK, NPM_DEPLOYMENT, SIGNATURE_CHECK, TEST_DEPLOYMENT, TOKENS, XLM } from "../../cli/src/core/deployments.ts";
import {
  ACCOUNT,
  ACCOUNT_ENTRY,
  contractMap,
  ended,
  eventPage,
  HEALTH,
  listedEvent,
  NOT_FOUND,
  READY,
  startStellarServer,
} from "../../cli/test/stellar-server.ts";
import { runAgainst } from "../test/run-script.ts";

/** In ledgers, as on testnet. */
const MAXIMUM = 3_110_400;
const base64 = (contractId: string) => new Contract(contractId).getFootprint().toXDR("base64");
const SHORT = base64(SIGNATURE_CHECK.contractId);
/** What a token contract keeps about the test escrow. */
const balanceKey = (token: string) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(token).toScAddress(),
      key: xdr.ScVal.scvVec([nativeToScVal("Balance", { type: "symbol" }), new Address(TEST_DEPLOYMENT.contractId).toScVal()]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  ).toXDR("base64");

/** The instance of a contract, which names its code. */
function instanceOf(contractId: string): string {
  const instance = new xdr.ScContractInstance({
    executable: xdr.ContractExecutable.contractExecutableWasm(new Uint8Array(32).fill(7)),
    storage: null,
  });
  return xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Address(contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvContractInstance(instance),
    }),
  ).toXDR("base64");
}

/** The payments of many packages, each with entries of its own. The first one is named like an entry of a contract. */
function payments(count: number) {
  const data = contractMap({
    amount: nativeToScVal(1n, { type: "i128" }),
    token: nativeToScVal(XLM.contractId, { type: "address" }),
  });
  const payer = nativeToScVal(ACCOUNT, { type: "address" });
  return Array.from({ length: count }, (_, index) => {
    const topics = [nativeToScVal("funded", { type: "symbol" }), nativeToScVal(index === 0 ? "qrcode" : `package-${index}`), payer];
    return listedEvent(String(index), TEST_DEPLOYMENT.contractId, topics, data);
  });
}

/**
 * Starts a testnet where only the signature check needs an extension, unless
 * `left` says otherwise, and runs the script on it.
 *
 * @param passes - whether the network accepts the extension.
 * @param packages - how many were paid. With any, every entry needs an extension.
 * @param short - the entries that need one without any package.
 * @param absent - an entry that does not exist.
 * @param spread - how many ledgers less each entry has than the one listed before it.
 */
async function run(
  t: TestContext,
  args: string[],
  { left = 1000, passes = true, packages = 0, short = [SHORT], absent = "", spread = 0 } = {},
) {
  const instances = new Map(
    [NPM_DEPLOYMENT, TEST_DEPLOYMENT, SIGNATURE_CHECK].map(({ contractId }) => [base64(contractId), instanceOf(contractId)]),
  );
  const archival = xdr.LedgerEntryData.configSetting(
    xdr.ConfigSettingEntry.configSettingStateArchival(
      new xdr.StateArchivalSettings({
        maxEntryTtl: MAXIMUM,
        minTemporaryTtl: 1,
        minPersistentTtl: 1,
        persistentRentRateDenominator: 1n,
        tempRentRateDenominator: 1n,
        maxEntriesToArchive: 1,
        liveSorobanStateSizeWindowSampleSize: 1,
        liveSorobanStateSizeWindowSamplePeriod: 1,
        evictionScanSize: 1,
        startingEvictionScanLevel: 1,
      }),
    ),
  ).toXDR("base64");
  const extended: string[][] = [];
  const read: number[] = [];
  const results = new Map<string, object>();
  const server = await startStellarServer(t, {
    ...READY,
    getHealth: HEALTH,
    getEvents: ({ filters }: { filters: { contractIds: string[] }[] }) =>
      eventPage(100, filters[0]!.contractIds[0] === TEST_DEPLOYMENT.contractId ? payments(packages) : []),
    getLedgerEntries: ({ keys }: { keys: string[] }) => {
      read.push(keys.length);
      const entries = keys.filter((key) => key !== absent).map((key, index, { length }) => {
        const { type } = xdr.LedgerKey.fromXDR(key, "base64");
        return {
          ...ACCOUNT_ENTRY,
          key,
          xdr: instances.get(key) ?? (type === "configSetting" ? archival : ACCOUNT_ENTRY.xdr),
          liveUntilLedgerSeq: 1 + (short.includes(key) || packages > 0 ? left + (length - 1 - index) * spread : MAXIMUM - 1),
        };
      });
      return { latestLedger: 1, entries };
    },
    simulateTransaction: ({ transaction }: { transaction: string }) => {
      const envelope = xdr.TransactionEnvelope.fromXDR(transaction, "base64");
      assert.ok(envelope.type === "envelopeTypeTx" && envelope.v1.tx.ext.type === "sorobanData");
      extended.push(envelope.v1.tx.ext.sorobanData.resources.footprint.readOnly.map((key) => key.toXDR("base64")));
      return READY["simulateTransaction"];
    },
    sendTransaction: ({ transaction }: { transaction: string }) => {
      const hash = toHex(TransactionBuilder.fromXDR(transaction, NETWORK.passphrase).hash());
      results.set(hash, ended(transaction, passes ? xdr.ScVal.scvVoid() : null));
      return { status: "PENDING", hash };
    },
    getTransaction: ({ hash }: { hash: string }) => results.get(hash) ?? NOT_FOUND,
  });
  return { ...(await runAgainst(server.url, "lifetimes/run.ts", args)), ...server, extended, read, hashes: [...results.keys()] };
}

test("shows the dates and sends nothing without --extend", async (t) => {
  const { code, output, asked, sent } = await run(t, []);
  assert.equal(code, 0, output);
  assert.match(output, /signature check: instance +\d{4}-\d\d-\d\d, in 0 days/);
  assert.match(output, /npm escrow: instance +\d{4}-\d\d-\d\d, in 179 days/);
  assert.deepEqual(sent, []);
  assert.ok(!asked.includes("simulateTransaction"));
});

test("counts the entries of packages apart, whatever their names", async (t) => {
  const { code, output } = await run(t, [], { packages: 2 });
  assert.equal(code, 0, output);
  // A claim, a pot and a deposit each.
  assert.match(output, /^6 package entries /m);
  assert.match(output, /^test escrow: XLM balance /m);
  assert.doesNotMatch(output, /qrcode/);
});

test("extends only what needs it", async (t) => {
  const { code, output, sent, extended, hashes } = await run(t, ["--extend"]);
  assert.equal(code, 0, output);
  assert.equal(sent.length, 1);
  assert.deepEqual(extended, [[SHORT]]);
  assert.match(output, new RegExp(`Extended 1 entries: .*${hashes[0]}`));

  const full = await run(t, ["--extend"], { left: MAXIMUM - 1000 });
  assert.equal(full.code, 0, full.output);
  assert.match(full.output, /nothing to extend/);
  assert.deepEqual(full.sent, []);
});

test("extends the balance of an escrow after a week without events, and does without one that does not exist", async (t) => {
  const [xlm, usdc] = TOKENS.map(({ contractId }) => balanceKey(contractId));
  const { code, output, extended } = await run(t, ["--extend"], { short: [xlm!], absent: usdc! });
  assert.equal(code, 0, output);
  assert.deepEqual(extended, [[xlm]]);
  assert.match(output, /^test escrow: XLM balance /m);
  assert.doesNotMatch(output, /^test escrow: USDC balance /m);
});

test("gives the date of the first package entry to expire, whatever the order of the answer", async (t) => {
  const { code, output } = await run(t, [], { packages: 2, spread: 17_280 });
  assert.equal(code, 0, output);
  assert.match(output, /^6 package entries .*, in 0 days, for the first to expire$/m);
});

test("splits many entries, within what a request and a transaction can hold", async (t) => {
  const { code, output, sent, extended, read } = await run(t, ["--extend"], { packages: 150 });
  assert.equal(code, 0, output);
  assert.ok(Math.max(...read) <= 200, `${Math.max(...read)} keys in one request`);
  assert.ok(Math.max(...extended.map((keys) => keys.length)) <= 400);
  assert.equal(sent.length, extended.length);
  const keys = extended.flat();
  // Each package has a claim, a pot and a deposit, on top of the entries of the contracts.
  assert.ok(keys.length > 450, `${keys.length} entries`);
  assert.equal(new Set(keys).size, keys.length);
});

test("exits with 1 and names the transaction when an extension fails", async (t) => {
  const { code, output, hashes } = await run(t, ["--extend"], { passes: false });
  assert.equal(code, 1, output);
  assert.match(output, new RegExp(`Stopped: The extension failed: .*${hashes[0]}`));
});

test("refuses an option it does not know, before any request", async (t) => {
  for (const args of [["--extends"], ["extend"], ["--extend=no"]]) {
    const { code, output, asked } = await run(t, args);
    assert.equal(code, 1, output);
    assert.match(output, /The only option is `--extend`/);
    assert.deepEqual(asked, []);
  }
});
