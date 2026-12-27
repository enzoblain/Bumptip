import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { npmPack } from "./npm-pack.ts";

test("packs a folder named without `./`, rather than the npm package of that name", (t) => {
  const work = mkdtempSync(join(tmpdir(), "bumptip-npm-pack-"));
  const start = process.cwd();
  t.after(() => {
    process.chdir(start);
    rmSync(work, { recursive: true });
  });
  mkdirSync(join(work, "express"));
  writeFileSync(join(work, "express/package.json"), JSON.stringify({ name: "from-the-folder", version: "1.0.0" }));
  process.chdir(work);
  // Were npm to look for the package, this test would fail without asking for it.
  process.env["npm_config_offline"] = "true";
  assert.equal(npmPack("express", work).file, join(work, "from-the-folder-1.0.0.tgz"));
});
