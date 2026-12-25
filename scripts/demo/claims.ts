import { randomBytes } from "node:crypto";
import { Contract, nativeToScVal, type xdr } from "@stellar/stellar-sdk/base";
import { toHex } from "../../cli/src/core/bytes.ts";
import { CLAIM_TAG, formatClaimVersion, type Claim } from "../../cli/src/core/claim-version.ts";
import { TEST_DEPLOYMENT } from "../../cli/src/core/deployments.ts";
import type { ClaimProof } from "../../cli/src/core/escrow.ts";
import { fetchPackage, fetchRegistryKeys, readVersion } from "../../cli/src/core/registry.ts";
import { proveVersion } from "../../cli/src/core/signature.ts";
import { answer, emptyRegistry, publish, TEST_REGISTRY } from "../../cli/test-registry/registry.ts";

/** Returns a package name nobody used: anyone can claim a known one with the public fake key. */
export function newPackageName(label: string): string {
  return `bumptip-demo-${label}-${toHex(randomBytes(6))}`;
}

/**
 * TEST DATA: publishes a claim version in a fake registry held in memory,
 * reads it back as the CLI reads npm, and returns what the contract needs.
 */
export async function publishTestClaim(name: string, claim: Claim): Promise<ClaimProof> {
  const version = formatClaimVersion(claim);
  const tarball = Buffer.from(`TEST DATA: ${name}@${version}`);
  const answers = publish(emptyRegistry(), { name, version, tag: CLAIM_TAG, tarball });
  const registry = { url: TEST_REGISTRY.url, fetch: async (url: string) => answer(answers, url) };
  const published = readVersion((await fetchPackage(registry, name))!, version)!;
  const { signature } = await proveVersion(published, await fetchRegistryKeys(registry));
  return { package: name, version, integrity: published.integrity, signature };
}

/** The same call as `Escrow.claim`, to send even though it must fail. */
export function claimOperation(proof: ClaimProof): xdr.Operation {
  const text = (value: string) => nativeToScVal(value, { type: "string" });
  return new Contract(TEST_DEPLOYMENT.contractId).call(
    "claim",
    text(proof.package),
    text(proof.version),
    text(proof.integrity),
    nativeToScVal(proof.signature),
  );
}

/** Tells whether a simulation stopped for the expected reason, such as `Contract, #8808`. */
export function failsWith(failure: string | null, reason: string): boolean {
  // The first error is the one the caller gets; the log repeats inner ones after it.
  return /Error\((\w+, #?\w+)\)/.exec(failure ?? "")?.[1] === reason;
}

/** Aligns rows in columns. */
export function formatTable(rows: string[][]): string {
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  return rows
    .map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd())
    .join("\n");
}
