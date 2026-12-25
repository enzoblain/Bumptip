import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatClaimVersion, type Claim } from "./core/claim-version.ts";
import { NPM_REGISTRY } from "./core/registry.ts";

/** Tag of claim versions: `npm install <name>` keeps following `latest`. */
export const CLAIM_TAG = "stellar";

/**
 * Writes the package that states a claim to a new temporary folder, away from
 * the author's own files.
 *
 * @returns the folder to publish.
 */
export async function writeClaimFolder(name: string, claim: Claim): Promise<string> {
  const manifest = {
    name,
    version: formatClaimVersion(claim),
    description: `Payout address of ${name} on Stellar testnet. It contains no code: do not install it.`,
    // No `scripts`, `bin`, `main` or dependency: installing the version runs nothing.
    files: ["README.md"],
    // Protects `latest` even if the author forgets `--tag`.
    publishConfig: { registry: `${NPM_REGISTRY.url}/`, tag: CLAIM_TAG },
  };
  const readme = `# ${name}: payout address

**This version contains no code: do not install it.** To use the package, run \`npm install ${name}\`.

Its number states where the author of \`${name}\` collects the money people set aside for it with [Bumptip](https://github.com/enzoblain/Bumptip), on the Stellar test network:

\`\`\`
${claim.address}
\`\`\`
`;
  const folder = await mkdtemp(join(tmpdir(), "bumptip-claim-"));
  await writeFile(join(folder, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(join(folder, "README.md"), readme);
  return folder;
}
