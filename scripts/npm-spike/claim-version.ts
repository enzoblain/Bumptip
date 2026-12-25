import { StrKey } from "@stellar/stellar-sdk";

const CLAIM_VERSION = /^0\.0\.0-stellar\.(0|[1-9]\d*)\.(G[A-Z2-7]{55})$/;

/** What an author states by publishing a claim version. */
export interface Claim {
  sequence: number;
  address: string;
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
  if (!StrKey.isValidEd25519PublicKey(address)) {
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
  if (!Number.isSafeInteger(sequence) || !StrKey.isValidEd25519PublicKey(address)) return null;
  return { sequence, address };
}
