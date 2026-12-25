import {
  CLAIM_TAG,
  formatClaimVersion,
  looksLikeClaim,
  parseClaimVersion,
} from "../core/claim-version.ts";
import type { StandingClaim } from "../core/contract-values.ts";
import { listClaims, type Package } from "../core/registry.ts";
import { UserError } from "../core/user-error.ts";
import { writeClaimFolder } from "./claim-folder.ts";
import type { Context } from "./context.ts";

/**
 * Writes the next claim of a package to a folder and explains how to publish
 * it. Its number is above every one already used, on npm or in the contract.
 *
 * @param standing - the claim the contract has now.
 * @param address - the account the claim pays.
 * @throws UserError if no larger number is left.
 */
export async function prepareClaim(
  { mode, escrow, print }: Context,
  found: Package,
  standing: StandingClaim | null,
  address: string,
): Promise<void> {
  const { name, distTags } = found;
  const used = found.usedVersions.map((version) => parseClaimVersion(version)?.sequence ?? 0);
  const sequence = Math.max(0, standing?.sequence ?? 0, ...used) + 1;
  if (!Number.isSafeInteger(sequence)) {
    throw new UserError(
      `${name} already has a claim with the largest possible number: no other claim can replace it.`,
    );
  }
  const folder = await writeClaimFolder(name, { sequence, address }, mode.warning !== null);

  print(`Claim ${sequence} of ${name} is ready. Nothing was published.`);
  print("");
  print(`  Version  ${formatClaimVersion({ sequence, address })}`);
  print(`  Pays     ${address}`);
  print(`  Files    ${folder}`);
  print("");
  const [latest] = listClaims(found);
  if (latest?.address === address && latest.sequence > (standing?.sequence ?? -1)) {
    print(
      `Claim ${latest.sequence} is already published and pays the same address. Try to submit it first: \`${mode.command("claim", `${name}@${latest.version}`)}\``,
    );
  }
  if (standing) print(`It will replace claim ${standing.sequence}, which pays ${standing.payout}.`);
  if (!(await escrow.accountExists(address))) {
    print("This account does not exist on testnet yet. Create it before the release, which could fail otherwise.");
  }
  const tagged = distTags[CLAIM_TAG];
  if (tagged && !looksLikeClaim(tagged)) {
    print(
      `Your \`${CLAIM_TAG}\` tag points to ${tagged}. To keep it, replace \`--tag ${CLAIM_TAG}\` below by another tag, except \`latest\`.`,
    );
  }
  print("1. Check the files, then publish them from an account that owns the package:");
  print(`     ${mode.publishCommand(folder)}`);
  print(`   Your own files are not touched, and \`latest\` stays on ${distTags["latest"] ?? "its version"}.`);
  print("   A published version is public, and its number can never be used again.");
  if (!mode.warning) {
    print("   We have not tested yet whether npm accepts and signs such a version.");
  }
  print(`2. Then submit it: \`${mode.command("claim", name)}\``);
}
