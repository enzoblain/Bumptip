import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { formatClaimVersion } from "../../cli/src/core/claim-version.ts";
import { npmPack } from "../../cli/test-registry/npm-pack.ts";
import { CLAIM, PACKAGE_NAME, TYPESCRIPT, writeClaim, writeCode } from "./npm-package.ts";

const work = mkdtempSync(join(tmpdir(), "bumptip-npm-package-"));
after(() => rmSync(work, { recursive: true }));

/** Packs a version and installs it as a user would, in an empty folder and without the network. */
function install(version: string): string {
  const tarball = npmPack(join(work, version), work).file;
  const project = join(work, `${version}-user`);
  mkdirSync(project);
  writeFileSync(join(project, "package.json"), "{}");
  execFileSync("npm", ["install", tarball, "--offline", "--no-audit", "--no-fund"], { cwd: project });
  assert.deepEqual(readdirSync(join(project, "node_modules")).filter((name) => !name.startsWith(".")), [PACKAGE_NAME]);
  return project;
}

const readManifest = (project: string) =>
  JSON.parse(readFileSync(join(project, "node_modules", PACKAGE_NAME, "package.json"), "utf8")) as Record<string, unknown>;

test("the code works from plain JavaScript once installed, with its types", () => {
  writeCode(join(work, "code"));
  const project = install("code");
  const run = (file: string, code: string) => {
    writeFileSync(join(project, file), code);
    return JSON.parse(execFileSync(process.execPath, [file], { cwd: project, encoding: "utf8" })) as unknown;
  };
  const use = `
    const version = formatClaimVersion(${JSON.stringify(CLAIM)});
    const altered = version.slice(0, -1) + "A";
    console.log(JSON.stringify([version, parseClaimVersion(version), parseClaimVersion(altered), looksLikeClaim(altered)]));`;
  const names = "{ formatClaimVersion, looksLikeClaim, parseClaimVersion }";
  const expected = [formatClaimVersion(CLAIM), CLAIM, null, true];
  assert.deepEqual(run("import.mjs", `import ${names} from "${PACKAGE_NAME}";${use}`), expected);
  assert.deepEqual(run("require.cjs", `const ${names} = require("${PACKAGE_NAME}");${use}`), expected);

  writeFileSync(
    join(project, "typed.mts"),
    `import { parseClaimVersion, type Claim } from "${PACKAGE_NAME}";
    export const claim: Claim | null = parseClaimVersion("1.0.0");
    // @ts-expect-error: a version is a text.
    parseClaimVersion(1);`,
  );
  execFileSync(process.execPath, [TYPESCRIPT, "--noEmit", "--strict", "--module", "nodenext", "--types", "", "typed.mts"], {
    cwd: project,
    stdio: "inherit",
  });

  const files = readdirSync(join(project, "node_modules", PACKAGE_NAME)).sort();
  assert.deepEqual(files, ["LICENSE", "README.md", "claim-version.d.ts", "claim-version.js", "package.json"]);
  const manifest = readManifest(project);
  assert.equal(manifest["version"], "1.0.0");
  for (const field of ["scripts", "dependencies", "bin", "private"]) assert.ok(!(field in manifest), field);
});

test("the claim is the version that an author would publish, under its own tag", async () => {
  await writeClaim(join(work, "claim"));
  const manifest = readManifest(install("claim"));
  // Written out: once published, neither the number nor the address can be corrected.
  assert.equal(manifest["version"], "0.0.0-stellar.1.GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR");
  assert.equal((manifest["publishConfig"] as { tag: string }).tag, "stellar");
  for (const field of ["scripts", "dependencies", "bin", "private"]) assert.ok(!(field in manifest), field);
});
