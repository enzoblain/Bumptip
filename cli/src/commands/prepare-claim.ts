import {
  chooseNumber,
  describeAccepted,
  findRivals,
  pickClaim,
  placeNumber,
} from "../core/claim-rule.ts";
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
 * it. Its number is one that nobody used on npm and that the contract accepts.
 *
 * @param standing - the claim the contract has now.
 * @param address - the account the claim pays.
 * @throws UserError if every number the contract accepts is used.
 */
export async function prepareClaim(
  { mode, escrow, print }: Context,
  found: Package,
  standing: StandingClaim | null,
  address: string,
): Promise<void> {
  const { name, distTags } = found;
  const claims = listClaims(found);
  const used = found.usedVersions.flatMap((version) => parseClaimVersion(version) ?? []);
  const sequence = chooseNumber(used, standing, address);
  const accepted = pickClaim(claims, standing);
  const published =
    accepted && placeNumber(accepted.sequence, standing) === "accepted" ? accepted : null;
  if (sequence === null) {
    throw new UserError(
      `Every number that the contract accepts for ${name}, ${describeAccepted(standing)}, is already used on npm. ${
        published
          ? `Submit the largest one, which moves the limit up, then run this command again at once: \`${mode.command("claim", `${name}@${published.version}`)}\`. Until your own claim replaces it, it pays ${published.address}.`
          : "None of these versions is on npm any more, so no claim can be prepared."
      }`,
    );
  }
  const version = formatClaimVersion({ sequence, address });
  const folder = await writeClaimFolder(name, { sequence, address }, mode.warning !== null);

  print(`Claim ${sequence} of ${name} is ready. Nothing was published.`);
  print("");
  print(`  Version  ${version}`);
  print(`  Pays     ${address}`);
  print(`  Files    ${folder}`);
  print("");
  if (published?.address === address) {
    print(
      `Claim ${published.sequence} is already published and pays the same address. Try to submit it first: \`${mode.command("claim", `${name}@${published.version}`)}\``,
    );
  }
  if (standing) print(`It will replace claim ${standing.sequence}, which pays ${standing.payout}.`);
  const [rival] = findRivals(sequence, used, address);
  if (rival) {
    print(
      `Someone could then replace it with claim ${rival.sequence}, published before, which pays ${rival.address}. If that happens, run this command again before the end of the new delay.`,
    );
  }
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
  print(`2. Then submit it: \`${mode.command("claim", `${name}@${version}`)}\``);
}
