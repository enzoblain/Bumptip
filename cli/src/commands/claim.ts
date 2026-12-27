import { toHex } from "../core/bytes.ts";
import {
  competingAddresses,
  describeAccepted,
  isStanding,
  pickClaim,
  placeNumber,
} from "../core/claim-rule.ts";
import { isAccountAddress } from "../core/claim-version.ts";
import type { StandingClaim } from "../core/contract-values.ts";
import { transactionUrl } from "../core/deployments.ts";
import {
  fetchRegistryKeys,
  listClaims,
  readVersion,
  type Package,
  type PublishedClaim,
} from "../core/registry.ts";
import { proveVersion } from "../core/signature.ts";
import { UsageError, UserError } from "../core/user-error.ts";
import type { Mode } from "../mode.ts";
import { readSpec, requirePackage, type Context } from "./context.ts";
import { prepareClaim } from "./prepare-claim.ts";
import { printStanding } from "./standing-claim.ts";

/**
 * Submits a published claim to the contract or, with `to`, only prepares the
 * next one to publish.
 *
 * @param to - the author's address, to prepare a claim that pays it. Nothing
 *   is signed or sent then, whatever is already published.
 */
export async function claim(context: Context, argument: string, to?: string): Promise<void> {
  const { name, version } = readSpec(argument);
  if (to !== undefined && version !== null) {
    throw new UsageError("Give either a published version or --to, not both.");
  }
  if (to !== undefined && !isAccountAddress(to)) {
    throw new UsageError(
      "The address after --to is not a Stellar account. Copy it again: it starts with G and has 56 characters.",
    );
  }

  const found = await requirePackage(context.mode, name);
  const standing = await context.escrow.getClaim(name);
  if (to !== undefined) return prepareClaim(context, found, standing, to);
  await submitClaim(context, found, standing, selectClaim(context.mode, found, standing, version));
}

async function submitClaim(
  context: Context,
  found: Package,
  standing: StandingClaim | null,
  { version, sequence, address }: PublishedClaim,
): Promise<void> {
  const { mode, escrow, print } = context;
  const { name } = found;
  if (standing && isStanding({ sequence, address }, standing)) {
    print(`Claim ${sequence} of ${name} is already recorded.`);
    await printStanding(context, name, standing);
    return;
  }
  const placement = placeNumber(sequence, standing);
  const prepare = `\`${mode.command("claim", name, " --to <address>")}\` prepares`;
  if (standing && placement === "stale") {
    throw new UserError(
      `The contract already has claim ${standing.sequence}, which pays ${standing.payout}. To replace it, publish a larger number: ${prepare} it.`,
    );
  }
  if (placement === "out-of-reach") {
    throw new UserError(
      `The contract would refuse claim ${sequence} of ${name}: ${standing ? `after claim ${standing.sequence}` : "for a first claim"}, it only accepts numbers ${describeAccepted(standing)}. Nothing was sent. ${prepare} one that it accepts.`,
    );
  }

  // `selectClaim` only returns published versions.
  const published = readVersion(found, version)!;
  const contractKey = new Uint8Array(await escrow.npmKey());
  let proof;
  try {
    proof = await proveVersion(published, await fetchRegistryKeys(mode.registry), contractKey);
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new UserError(
      `${(error as Error).message}. Nothing was sent. See the details with \`${mode.command("verify", `${name}@${version}`)}\`.`,
      { cause: error },
    );
  }
  print(`${name}@${version}`);
  print(`  ok    Signature: ${mode.signedBy} signed this name, version and integrity`);
  if (toHex(contractKey) !== toHex(proof.publicKey)) {
    throw new UserError(
      "The version is signed with a key the contract does not use, so it would refuse it. If npm changed its key recently, wait until the contract uses the new one, then publish a larger number.",
    );
  }

  const receipt = await escrow.claim(await context.loadSigner(), {
    package: name,
    version,
    integrity: published.integrity,
    signature: proof.signature,
  });
  print(`  ok    Contract: claim ${sequence} accepted`);
  print(`        ${transactionUrl(receipt.hash)}`);
  print("");
  await printStanding(context, name, receipt.value);
}

/**
 * Chooses the claim to submit: the requested version, or the largest number
 * that the contract accepts.
 *
 * @throws UserError without a requested version if several addresses compete:
 *   the largest number could be a thief's.
 */
function selectClaim(
  mode: Mode,
  found: Package,
  standing: StandingClaim | null,
  version: string | null,
): PublishedClaim {
  const { name } = found;
  const claims = listClaims(found);
  if (version !== null) {
    const requested = claims.find((candidate) => candidate.version === version);
    if (requested) return requested;
    throw new UserError(
      `${name}@${version} is not a published claim. See why with \`${mode.command("verify", `${name}@${version}`)}\`.`,
    );
  }
  const addresses = competingAddresses(claims, standing);
  if (addresses.length > 1) {
    throw new UserError(
      [
        `The claims of ${name} pay different addresses, and npm does not say which one belongs to its owner. Nothing was sent. Submit the one you trust by its version:`,
        ...addresses.map((address) => describeAddress(mode, name, claims, standing, address)),
      ].join("\n"),
    );
  }
  const picked = pickClaim(claims, standing);
  if (picked) return picked;
  throw new UserError(
    `${name} has no published claim. If you are its author, prepare one with \`${mode.command("claim", name, " --to <your G address>")}\`. If you just published it, wait a minute and try again.`,
  );
}

/** Shows an address among those that compete, with the command that chooses it if there is one. */
function describeAddress(
  mode: Mode,
  name: string,
  claims: PublishedClaim[],
  standing: StandingClaim | null,
  address: string,
): string {
  const candidate = pickClaim(claims.filter((claim) => claim.address === address), standing);
  if (candidate && placeNumber(candidate.sequence, standing) === "accepted") {
    return `  ${address}, claim ${candidate.sequence}: \`${mode.command("claim", `${name}@${candidate.version}`)}\``;
  }
  // `competingAddresses` only returns the standing address and published ones.
  return address === standing?.payout
    ? `  ${address}, claim ${standing.sequence}: it stands now`
    : `  ${address}, claim ${candidate!.sequence}: refused now, the contract only accepts numbers ${describeAccepted(standing)}. If it is yours, \`${mode.command("claim", name, ` --to ${address}`)}\` prepares a new one`;
}
