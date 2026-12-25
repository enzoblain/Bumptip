import { StrKey } from "@stellar/stellar-sdk/base";

const CLAIM_VERSION = /^0\.0\.0-stellar\.(0|[1-9]\d*)\.(G[A-Z2-7]{55})$/;

/** Tag of claim versions: `npm install <name>` keeps following `latest`. */
export const CLAIM_TAG = "stellar";

/** What an author states by publishing a claim version. */
export interface Claim {
  sequence: number;
  address: string;
}

/** Tells whether a text is the address of a Stellar account, checksum included. */
export function isAccountAddress(address: string): boolean {
  return StrKey.isValidEd25519PublicKey(address);
}

/**
 * Builds the version number that claims a package's money for a Stellar address.
 *
 * @throws if the sequence is not a non-negative integer or the address is not a valid account.
 */
export function formatClaimVersion({ sequence, address }: Claim): string {
  if (!Number.isSafeInteger(sequence) || sequence < 0) {
    throw new Error(`Invalid claim sequence: ${sequence}`);
  }
  if (!isAccountAddress(address)) {
    throw new Error(`Invalid Stellar address: ${address}`);
  }
  return `0.0.0-stellar.${sequence}.${address}`;
}

/** Reads a claim version; returns null for any other version, a wrong address checksum included. */
export function parseClaimVersion(version: string): Claim | null {
  const match = CLAIM_VERSION.exec(version);
  if (!match) return null;
  const sequence = Number(match[1]);
  const address = match[2]!;
  if (!Number.isSafeInteger(sequence) || !isAccountAddress(address)) return null;
  return { sequence, address };
}

/** Tells whether a version was probably meant as a claim, valid or not. */
export function looksLikeClaim(version: string): boolean {
  return /^0\.0\.0-stellar\b/i.test(version);
}
