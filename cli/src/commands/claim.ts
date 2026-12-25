import { toHex } from "../core/bytes.ts";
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
  await submitClaim(context, found, standing, selectClaim(context.mode, found, version));
}

async function submitClaim(
  context: Context,
  found: Package,
  standing: StandingClaim | null,
  { version, sequence, address }: PublishedClaim,
): Promise<void> {
  const { mode, escrow, print } = context;
  const { name } = found;
  if (standing && standing.sequence >= sequence) {
    if (standing.sequence > sequence || standing.payout !== address) {
      throw new UserError(
        `The contract already has claim ${standing.sequence}, which pays ${standing.payout}. To replace it, publish a larger number: \`${mode.command("claim", name, " --to <address>")}\` prepares it.`,
      );
    }
    print(`Claim ${sequence} of ${name} is already recorded.`);
    await printStanding(context, name, standing);
    return;
  }

  // `selectClaim` only returns published versions.
  const published = readVersion(found, version)!;
  let proof;
  try {
    proof = await proveVersion(published, await fetchRegistryKeys(mode.registry));
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new UserError(
      `${(error as Error).message}. Nothing was sent. See the details with \`${mode.command("verify", `${name}@${version}`)}\`.`,
      { cause: error },
    );
  }
  print(`${name}@${version}`);
  print(`  ok    Signature: ${mode.signedBy} signed this name, version and integrity`);
  if (toHex(await escrow.npmKey()) !== toHex(proof.publicKey)) {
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

/** Chooses the claim to submit: the requested version, or the largest number. */
function selectClaim(
  mode: Mode,
  found: Package,
  version: string | null,
): PublishedClaim {
  const claims = listClaims(found);
  if (version !== null) {
    const requested = claims.find((candidate) => candidate.version === version);
    if (requested) return requested;
    throw new UserError(
      `${found.name}@${version} is not a published claim. See why with \`${mode.command("verify", `${found.name}@${version}`)}\`.`,
    );
  }
  const [latest, next] = claims;
  if (!latest) {
    throw new UserError(
      `${found.name} has no published claim. If you are its author, prepare one with \`${mode.command("claim", found.name, " --to <your G address>")}\`. If you just published it, wait a minute and try again.`,
    );
  }
  if (next?.sequence === latest.sequence) {
    throw new UserError(
      `Two published claims of ${found.name} have number ${latest.sequence} but different addresses. Its author must publish a larger number: \`${mode.command("claim", found.name, " --to <address>")}\` prepares it.`,
    );
  }
  return latest;
}
