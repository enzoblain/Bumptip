/**
 * Builds the npm test package and rehearses its publication.
 *
 * Usage: npm run spike:build
 *
 * Never publishes: it ends by printing the command that does.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { formatClaimVersion } from "./claim-version.ts";
import { TEST_PACKAGE } from "./test-package.ts";

const { name, address, tag } = TEST_PACKAGE;
const version = formatClaimVersion(TEST_PACKAGE);

// No `scripts`, `bin`, `main` or dependency: installing the package runs nothing.
const manifest = {
  name,
  version,
  description: "Test package of the Bumptip project. It contains no code: do not install it.",
  keywords: ["test"],
  license: "Apache-2.0",
  files: ["README.md"],
};

const readme = `# ${name}

**This is a test package of the Bumptip project. It contains no code and has no use: do not install it.**

It checks that the npm registry accepts and signs a version number that holds a Stellar address:

\`\`\`
${version}
\`\`\`

\`${address}\` is a throwaway account on the Stellar **test** network. Do not send anything to it.
`;

const dist = join(import.meta.dirname, "dist");
const source = join(dist, "package");
rmSync(dist, { recursive: true, force: true });
mkdirSync(source, { recursive: true });
writeFileSync(join(source, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(join(source, "README.md"), readme);

const [packed] = Object.values(
  JSON.parse(
    execFileSync("npm", ["pack", source, "--json", "--pack-destination", dist], {
      encoding: "utf8",
    }),
  ) as Record<string, { filename: string; integrity: string }>,
);
if (!packed) throw new Error("npm pack produced no tarball");

const tarball = `./${relative(process.cwd(), join(dist, packed.filename))}`;
const publish = ["publish", tarball, "--tag", tag, "--access", "public"];
execFileSync("npm", [...publish, "--dry-run"], { stdio: "inherit" });

console.log(`
Built ${name}@${version}
Integrity ${packed.integrity}

To publish it, once logged in to npm:
  npm ${publish.join(" ")}`);
