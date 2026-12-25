/**
 * TEST DATA: creates the fake local registry, or adds a version to it.
 *
 * Usage: npm run test-registry [-- <folder>]
 *
 * Without argument, starts again with one package, `bumptip-example`. With a
 * folder prepared by `bumptip claim --test-data`, adds it as `npm publish`
 * would. Never contacts npm.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLAIM_TAG } from "../src/core/claim-version.ts";
import { UserError } from "../src/core/user-error.ts";
import { npmPack } from "./npm-pack.ts";
import { emptyRegistry, publish, readAnswers, writeAnswers, type PackedVersion } from "./registry.ts";

const EXAMPLE = { name: "bumptip-example", version: "1.0.0" };

function pack(folder: string, tag: string): PackedVersion {
  const { name, version } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as {
    name: string;
    version: string;
  };
  const destination = mkdtempSync(join(tmpdir(), "bumptip-pack-"));
  try {
    return { name, version, tag, tarball: readFileSync(npmPack(folder, destination).file) };
  } finally {
    rmSync(destination, { recursive: true });
  }
}

function packExample(): PackedVersion {
  const folder = mkdtempSync(join(tmpdir(), "bumptip-example-"));
  try {
    writeFileSync(join(folder, "package.json"), JSON.stringify(EXAMPLE));
    return pack(folder, "latest");
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const folder = process.argv[2];
try {
  const packed = folder ? pack(folder, CLAIM_TAG) : packExample();
  const file = writeAnswers(publish(folder ? readAnswers() : emptyRegistry(), packed));
  console.log(`TEST DATA: added ${packed.name}@${packed.version} to the FAKE local registry`);
  console.log(`  ${file}`);
  console.log("Nothing was sent to npm.");
} catch (error) {
  if (!(error instanceof UserError)) throw error;
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
}
