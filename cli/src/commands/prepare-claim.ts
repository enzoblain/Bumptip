import {
  chooseNumber,
  describeAccepted,
  findRivals,
  findTwin,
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
 * it. Its number is one that the contract accepts and that this address never used.
 *
 * @param standing - the claim the contract has now.
 * @param address - the account the claim pays.
 * @throws UserError if this address used every number that the contract accepts.
 */
export async function prepareClaim(
  { mode, escrow, print }: Context,
  found: Package,
  standing: StandingClaim | null,
  address: string,
): Promise<void> {
  const { name, distTags } = found;
  const used = found.usedVersions.flatMap((version) => parseClaimVersion(version) ?? []);
  const sequence = chooseNumber(used, standing, address);
  // The largest one of this address that can be submitted as it is.
  const published = listClaims(found).find(
    (claim) => claim.address === address && placeNumber(claim.sequence, standing) === "accepted",
  );
  if (sequence === null) {
    throw new UserError(
      `npm never takes a version twice, and this address already used every number that the contract accepts for ${name}, ${describeAccepted(standing)}. ${
        published
          ? `Submit the largest one: \`${mode.command("claim", `${name}@${published.version}`)}\``
          : "None of these versions is on npm any more: prepare a claim for another address of yours."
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
  if (published && findRivals(published.sequence, used, address).length === 0) {
    print(
      `Claim ${published.sequence} is already published and pays the same address. Try to submit it first: \`${mode.command("claim", `${name}@${published.version}`)}\``,
    );
  }
  if (standing) print(`It will replace claim ${standing.sequence}, which pays ${standing.payout}.`);
  if (findTwin(sequence, used, address)) {
    print(
      `Claim ${sequence} was also published for another address. If someone submits that one first, run this command again.`,
    );
  }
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
    print("   npm accepted and signed such a version of our own package, the only one tried so far.");
  }
  print(`2. Then submit it: \`${mode.command("claim", `${name}@${version}`)}\``);
}
