import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

test("refuses the core of the checkout around this one", async (t) => {
  const outer = mkdtempSync(join(tmpdir(), "bumptip-checkout-"));
  t.after(() => rmSync(outer, { recursive: true }));
  const inner = join(outer, "worktree");
  const install = (checkout: string, cli: string) => {
    mkdirSync(join(checkout, "node_modules"));
    symlinkSync(cli, join(checkout, "node_modules/bumptip"));
  };
  const check = join(inner, "web/require-own-core.ts");
  cpSync(join(ROOT, "web/require-own-core.ts"), check);
  cpSync(join(ROOT, "cli/package.json"), join(inner, "cli/package.json"));
  cpSync(join(ROOT, "cli/src/core"), join(inner, "cli/src/core"), { recursive: true });

  install(outer, join(ROOT, "cli"));
  await assert.rejects(import(pathToFileURL(check).href), /another checkout: .*Run `npm ci`/);
  install(inner, join(inner, "cli"));
  // A module that failed is not evaluated again under the same address.
  await import(`${pathToFileURL(check).href}?installed`);
});
