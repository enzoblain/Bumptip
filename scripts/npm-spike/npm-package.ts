import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeClaimFolder } from "../../cli/src/commands/claim-folder.ts";
import type { Claim } from "../../cli/src/core/claim-version.ts";
import manifest from "./package/package.json" with { type: "json" };

const ROOT = join(import.meta.dirname, "../..");
/** The TypeScript compiler, to run with Node. */
export const TYPESCRIPT = join(fileURLToPath(import.meta.resolve("typescript/package.json")), "../bin/tsc");

/** The package published to try a claim on the real npm registry. */
export const PACKAGE_NAME = manifest.name;

/** The claim published after the code. */
export const CLAIM: Claim = {
  /** npm never lets a version be published twice: raise it to publish another claim. */
  sequence: 1,
  /** Throwaway testnet account; its secret stays outside the repository. */
  address: "GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR",
};

/**
 * Writes the version that holds the code: `claim-version.ts` of the CLI,
 * compiled because Node does not run TypeScript from `node_modules`.
 *
 * @param folder - does not exist yet.
 */
export function writeCode(folder: string): void {
  cpSync(join(import.meta.dirname, "package"), folder, { recursive: true });
  copyFileSync(join(ROOT, "LICENSE"), join(folder, "LICENSE"));
  execFileSync(
    process.execPath,
    [
      ...[TYPESCRIPT, "--ignoreConfig", "--strict", "--declaration"],
      ...["--target", "es2022", "--module", "nodenext", "--types", "", "--outDir", folder],
      join(ROOT, "cli/src/core/claim-version.ts"),
    ],
    { stdio: "inherit" },
  );
}

/**
 * Writes the claim, with the code that prepares it for any author in
 * `bumptip claim --to`: npm then judges what authors will publish.
 *
 * @param folder - does not exist yet.
 */
export async function writeClaim(folder: string): Promise<void> {
  const prepared = await writeClaimFolder(PACKAGE_NAME, CLAIM, false);
  cpSync(prepared, folder, { recursive: true });
  rmSync(prepared, { recursive: true });
}
