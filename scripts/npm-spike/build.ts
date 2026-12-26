/**
 * Builds the two versions of the npm package that tries a real claim, first
 * its code then the claim, and rehearses their publication.
 *
 * Usage: npm run spike:build
 *
 * Never publishes: it ends by printing the commands that do. See docs/npm-spike.md.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { CLAIM_TAG } from "../../cli/src/core/claim-version.ts";
import { quote } from "../../cli/src/core/format.ts";
import { REAL } from "../../cli/src/mode.ts";
import { npmPack } from "../../cli/test-registry/npm-pack.ts";
import { writeClaim, writeCode } from "./npm-package.ts";

/** Writes a path as npm needs it: without `./`, it could be the name of a package or of a repository. */
const fromHere = (path: string) => `./${relative(process.cwd(), path)}`;

const dist = join(import.meta.dirname, "dist");
const [code, claim] = [join(dist, "code"), join(dist, "claim")];
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
writeCode(code);
await writeClaim(claim);
const tarballs = [code, claim].map((folder) => fromHere(npmPack(folder, dist).file));

// The folders are published, as authors do, not the tarballs: for a tarball, npm
// also makes its whole path on this computer public (`_resolved`, npm 11.21).
const rehearse = (args: string[]) =>
  // `--dry-run` sends nothing. `--force` skips what npm 11 and later check first: that
  // the version is new, so that this also runs after the publication, and that a
  // prerelease has a tag. So this would not notice that the claim has none.
  execFileSync("npm", ["publish", ...args, "--dry-run", "--force"], { stdio: "inherit" });
rehearse([code]);
rehearse([claim, "--tag", CLAIM_TAG]);

console.log(`
Nothing was published. The files, to look at them first:
  ${tarballs.join("\n  ")}

To publish, follow docs/npm-spike.md, which says what to check after each command:
  A. npm publish ${quote(fromHere(code))}
  B. ${REAL.publishCommand(fromHere(claim))}`);
