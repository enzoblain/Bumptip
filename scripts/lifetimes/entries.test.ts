import assert from "node:assert/strict";
import { test } from "node:test";
import { Address, nativeToScVal } from "@stellar/stellar-sdk/base";
import { TEST_DEPLOYMENT, TOKENS } from "../../cli/src/core/deployments.ts";
import { contractMap, eventPage, HEALTH, listedEvent, startStellarServer } from "../../cli/test/stellar-server.ts";
import { Testnet } from "../testnet/client.ts";
import { findActivity, packageEntries } from "./entries.ts";

const payer = "GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR";
const token = TOKENS[0]!.contractId;

test("lists each entry of a package once", async () => {
  const activity = [
    { name: "express", token, payer },
    { name: "express", token, payer },
    { name: "react" },
  ];
  const entries = await packageEntries("test", TEST_DEPLOYMENT.contractId, activity);
  assert.deepEqual(
    entries.map(({ label }) => label),
    [
      ...TOKENS.map(({ symbol }) => `${symbol} balance`),
      ...["claim of express", "money of express", "deposit for express", "claim of react"],
    ].map((what) => `test: ${what}`),
  );
});

test("finds the packages of every page of events", async (t) => {
  const { contractId } = TEST_DEPLOYMENT;
  const symbol = (name: string) => nativeToScVal(name, { type: "symbol" });
  const name = nativeToScVal("express", { type: "string" });
  const pages = [
    [
      listedEvent("1", contractId, [symbol("key_announced")], contractMap({})),
      listedEvent(
        "2",
        contractId,
        [symbol("funded"), name, new Address(payer).toScVal()],
        contractMap({ token: new Address(token).toScVal() }),
      ),
    ],
    [listedEvent("3", contractId, [symbol("claimed"), name], contractMap({}))],
  ];
  const starts: unknown[] = [];
  const { url } = await startStellarServer(t, {
    getHealth: HEALTH,
    getEvents: ({ startLedger }: { startLedger?: number }) => {
      starts.push(startLedger);
      return eventPage(starts.length * 50, pages[starts.length - 1]!);
    },
  });
  assert.deepEqual(await findActivity(new Testnet(url, []), contractId), [
    { name: "express", token, payer },
    { name: "express", token: undefined, payer: undefined },
  ]);
  assert.deepEqual(starts, [21, undefined]);

  const endless = await startStellarServer(t, {
    getHealth: HEALTH,
    getEvents: () => eventPage(50, []),
  });
  await assert.rejects(findActivity(new Testnet(endless.url, []), contractId), /too many events to list/);
  assert.equal(endless.asked.filter((method) => method === "getEvents").length, 100);
});
