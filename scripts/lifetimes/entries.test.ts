import assert from "node:assert/strict";
import { test } from "node:test";
import { TEST_DEPLOYMENT, TOKENS } from "../../cli/src/core/deployments.ts";
import { packageEntries } from "./entries.ts";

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
    ["claim of express", "money of express", "XLM balance", "deposit for express", "claim of react"].map(
      (what) => `test: ${what}`,
    ),
  );
});
