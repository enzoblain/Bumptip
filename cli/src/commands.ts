import { toHex } from "./core/bytes.ts";
import {
  CLAIM_TAG,
  formatClaimVersion,
  isAccountAddress,
  looksLikeClaim,
  parseClaimVersion,
} from "./core/claim-version.ts";
import { TOKENS, transactionUrl } from "./core/deployments.ts";
import type { StandingClaim } from "./core/contract-values.ts";
import type { Escrow } from "./core/escrow.ts";
import type { Signer } from "./core/signer.ts";
import { parsePackageSpec, type PackageSpec } from "./core/package-spec.ts";
import {
  fetchPackage,
  fetchRegistryKeys,
  fetchTarballIntegrity,
  listClaims,
  readVersion,
  type Package,
  type PublishedClaim,
} from "./core/registry.ts";
import { proveVersion } from "./core/signature.ts";
import { UsageError, UserError } from "./core/user-error.ts";
import { writeClaimFolder } from "./claim-folder.ts";
import { formatAmount, formatDuration, formatTime } from "./core/format.ts";
import type { Mode } from "./mode.ts";

const TOKEN_SYMBOLS = TOKENS.map(({ symbol }) => symbol);

/** What a command works with; tests replace the parts that reach the outside. */
export interface Context {
  mode: Mode;
  escrow: Pick<
    Escrow,
    "npmKey" | "getClaim" | "balance" | "claim" | "release" | "accountExists" | "ledgerTime"
  >;
  /** Only called when a transaction has to be signed. */
  loadSigner(): Promise<Signer>;
  print(line: string): void;
}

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

/** Sends the money that waits for a package to its claimed address, once the delay is over. */
export async function release(context: Context, argument: string): Promise<boolean> {
  const { mode, escrow, print } = context;
  const { name, version } = readSpec(argument);
  if (version !== null) throw new UsageError("Give the package without a version.");
  const standing = await escrow.getClaim(name);
  if (!standing) {
    throw new UserError(
      `Nobody has claimed ${name} yet. Its author can start with \`${mode.command("claim", name, " --to <address>")}\`.`,
    );
  }
  if (!(await printStanding(context, name, standing))) return false;

  const waiting = (await readBalances(context, name)).filter(({ amount }) => amount > 0n);
  if (waiting.length === 0) return true;
  const signer = await context.loadSigner();
  let complete = true;
  // One transaction per token: an account that refuses one can still get the others.
  for (const { token } of waiting) {
    try {
      const { hash, value } = await escrow.release(signer, name, token.contractId);
      print(`Sent ${formatAmount(value, token)} to ${standing.payout}`);
      print(`  ${transactionUrl(hash)}`);
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      complete = false;
      print(`Could not send the ${token.symbol}: ${error.message}`);
    }
  }
  return complete;
}

async function prepareClaim(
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

/** Shows a claim and what waits for it. Returns whether its delay is over, by the network's time. */
async function printStanding(
  context: Context,
  name: string,
  { sequence, payout, releaseAt }: StandingClaim,
): Promise<boolean> {
  const { mode, escrow, print } = context;
  const amounts = (await readBalances(context, name))
    .filter(({ amount }) => amount > 0n)
    .map(({ amount, token }) => formatAmount(amount, token));
  const remaining = releaseAt - (await escrow.ledgerTime());
  print(`  Claim    ${sequence}, pays ${payout}`);
  print(`  Waiting  ${amounts.join(", ") || "nothing"} (only ${TOKEN_SYMBOLS.join(" and ")} are checked)`);
  print(
    remaining > 0
      ? `  Delay    ends ${formatTime(releaseAt)}, in ${formatDuration(remaining)}. Payers can take their money back until then`
      : `  Delay    over since ${formatTime(releaseAt)}`,
  );
  print("");
  if (remaining > 0) print(`After the delay, anyone can send the money: \`${mode.command("release", name)}\``);
  else if (amounts.length > 0) print(`Anyone can send the money now: \`${mode.command("release", name)}\``);
  else print(`There is no ${TOKEN_SYMBOLS.join(" or ")} to send. Later payments will follow this claim.`);
  return remaining <= 0;
}

function readBalances({ escrow }: Context, name: string) {
  return Promise.all(
    TOKENS.map(async (token) => ({ token, amount: await escrow.balance(name, token.contractId) })),
  );
}

function readSpec(argument: string): PackageSpec {
  const spec = parsePackageSpec(argument);
  if (!spec) {
    throw new UsageError("This is not a package. Write it as express, @babel/core or express@5.3.0.");
  }
  return spec;
}

async function requirePackage({ registry }: Mode, name: string): Promise<Package> {
  const found = await fetchPackage(registry, name);
  if (found) return found;
  throw new UserError(
    `${name} is not on ${registry.url}. Check its spelling; private packages cannot be used.`,
  );
}
