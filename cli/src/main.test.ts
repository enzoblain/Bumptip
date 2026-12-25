import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import examples from "../../contracts/claims.json" with { type: "json" };

const MAIN = join(import.meta.dirname, "main.ts");
const ADDRESS = examples.claims[0]!.payout;

function exitCode(args: string[], env: NodeJS.ProcessEnv = {}): number | null {
  return spawnSync(process.execPath, [MAIN, ...args], { env: { ...process.env, ...env } }).status;
}

test("exits with 2 when an argument is missing or malformed", () => {
  for (const args of [
    [],
    ["publish", "express"],
    ["verify"],
    ["verify", "express", "lodash"],
    ["verify", "express", "--unknown"],
    ["verify", "not a package"],
    ["verify", "express", "--to", ADDRESS],
    ["claim", "express", "--to", "GABC"],
    ["claim", "express@5.3.0", "--to", ADDRESS],
    ["release", "express@5.3.0"],
  ]) {
    assert.equal(exitCode(args), 2, args.join(" "));
  }
});

test("exits with 0 for the help and 1 for another network", () => {
  assert.equal(exitCode(["--help"]), 0);
  assert.equal(exitCode(["release", "express"], { STELLAR_NETWORK_PASSPHRASE: "other" }), 1);
});
