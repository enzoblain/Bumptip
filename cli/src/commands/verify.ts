import { toHex } from "../core/bytes.ts";
import { looksLikeClaim, parseClaimVersion } from "../core/claim-version.ts";
import { fetchRegistryKeys, fetchTarballIntegrity, listClaims, readVersion } from "../core/registry.ts";
import { proveVersion } from "../core/signature.ts";
import { UserError } from "../core/user-error.ts";
import { readSpec, requirePackage, type Context } from "./context.ts";

/**
 * Explains whether a version is authentic and whether it is a claim.
 *
 * Without a version, looks at the package's latest claim, or at its `latest`
 * version if it has none.
 *
 * @returns whether everything that must hold does. Not being a claim is not a failure.
 */
export async function verify({ mode, print }: Context, argument: string): Promise<boolean> {
  const { name, version: requested } = readSpec(argument);
  const found = await requirePackage(mode, name);
  const version = requested ?? listClaims(found)[0]?.version ?? found.distTags["latest"];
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
    const { keyid, publicKey } = await proveVersion(published, await fetchRegistryKeys(mode.registry));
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
  } else if (looksLikeClaim(version)) {
    report(false, "Claim: malformed. The number or the address is wrong, so the contract refuses it");
  } else {
    print("  note  Claim: none. This is a normal version: it holds no Stellar address and collects nothing");
  }

  print("");
  if (!authentic) print("Result: at least one check failed.");
  else if (claim) print(`Result: valid claim. Anyone can submit it with \`${mode.command("claim", name)}\`.`);
  else print("Result: authentic version, not a claim.");
  return authentic;
}
