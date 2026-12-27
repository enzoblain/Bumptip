import { fromHex, toHex } from "../core/bytes.ts";
import {
  competingAddresses,
  describeAccepted,
  isStanding,
  pickClaim,
  placeNumber,
} from "../core/claim-rule.ts";
import { looksLikeClaim, parseClaimVersion, type Claim } from "../core/claim-version.ts";
import type { StandingClaim } from "../core/contract-values.ts";
import { fetchRegistryKeys, fetchTarballIntegrity, listClaims, readVersion } from "../core/registry.ts";
import { proveVersion } from "../core/signature.ts";
import { ConnectionError, UserError } from "../core/user-error.ts";
import { readSpec, requirePackage, type Context } from "./context.ts";

/**
 * Explains whether a version is authentic, whether it is a claim, and whether
 * the contract would accept its number now.
 *
 * Without a version, looks at the largest claim the contract accepts, else at
 * the one that stands, else at the largest, or at the package's `latest`
 * version if it has no claim.
 *
 * @returns whether everything that must hold does. Not being a claim is not a
 *   failure, nor is a number the contract refuses now: another claim changes that.
 */
export async function verify({ mode, escrow, print }: Context, argument: string): Promise<boolean> {
  const { name, version: requested } = readSpec(argument);
  const found = await requirePackage(mode, name);
  const claims = listClaims(found);
  // Undefined when the contract cannot be read: npm's part can be checked without it.
  const standing = claims.length > 0 ? await readStanding(escrow, name) : null;
  const version = requested ?? pickClaim(claims, standing ?? null)?.version ?? found.distTags["latest"];
  const published = version === undefined ? null : readVersion(found, version);
  if (!version || !published) {
    throw new UserError(
      `${name}${version ? `@${version}` : ""} is not published. Check the version on npmjs.com, or wait a minute if you just published it.`,
    );
  }

  print(`${name}@${version}`);
  print(`published ${published.publishedAt}`);
  print("");
  let authentic = true;
  const report = (passed: boolean, line: string) => {
    authentic &&= passed;
    print(`${passed ? "  ok  " : "  FAIL"}  ${line}`);
  };

  try {
    const { keyid, publicKey } = await proveVersion(
      published,
      await fetchRegistryKeys(mode.registry),
      fromHex(mode.deployment.registryPublicKey),
    );
    report(true, `Signature: ${mode.signedBy} signed this name, version and integrity (key ${keyid})`);
    if (toHex(publicKey) !== mode.deployment.registryPublicKey) {
      print("  note  Key: it is not the one the Bumptip contract was deployed with");
    }
  } catch (error) {
    if (error instanceof UserError) throw error;
    report(false, `Signature: ${(error as Error).message}. Do not trust this version`);
  }

  const intact = (await fetchTarballIntegrity(mode.registry, published)) === published.integrity;
  report(
    intact,
    intact
      ? "Contents: the published file matches the signed integrity"
      : "Contents: the published file is not the one that was signed. Do not install it",
  );

  const claim = parseClaimVersion(version);
  if (claim) {
    report(true, `Claim: number ${claim.sequence}, pays ${claim.address}`);
    if (found.distTags["latest"] === version) {
      print("  note  Tag: `latest` points to this claim, so `npm install` gets an empty package");
    }
    if (competingAddresses(claims, standing ?? null).length > 1) {
      print("  note  Others: claims of this package pay different addresses. Check that this one is the owner's");
    }
  } else if (looksLikeClaim(version)) {
    report(false, "Claim: malformed. The number or the address is wrong, so the contract refuses it");
  } else {
    print("  note  Claim: none. This is a normal version: it holds no Stellar address and collects nothing");
  }

  print("");
  if (!authentic) print("Result: at least one check failed.");
  else if (claim) print(`Result: valid claim${describePlace(claim, standing, mode.command("claim", `${name}@${version}`))}.`);
  else print("Result: authentic version, not a claim.");
  return authentic;
}

/** Reads the claim that stands; returns undefined when the contract gives no answer. */
async function readStanding(
  escrow: Context["escrow"],
  name: string,
): Promise<StandingClaim | null | undefined> {
  try {
    return await escrow.getClaim(name);
  } catch (error) {
    if (error instanceof ConnectionError) return undefined;
    throw error;
  }
}

/** Ends "valid claim" with what the contract would do with it now. */
function describePlace(
  claim: Claim,
  standing: StandingClaim | null | undefined,
  submit: string,
): string {
  if (standing === undefined) {
    return ". The contract could not be read, so whether it accepts this number now is not known";
  }
  if (isStanding(claim, standing)) return ", and the contract has it: it is the one that stands";
  const accepted = `the contract only accepts numbers ${describeAccepted(standing)} now`;
  switch (placeNumber(claim.sequence, standing)) {
    case "accepted":
      return `. Anyone can submit it with \`${submit}\``;
    case "stale":
      return `, but too old to be submitted: ${accepted}`;
    case "out-of-reach":
      return `, but its number is too large to be submitted: ${accepted}`;
  }
}
