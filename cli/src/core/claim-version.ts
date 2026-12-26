// Imports nothing, so that it also makes the npm package bumptip-claim-version on its own.

const CLAIM_VERSION = /^0\.0\.0-stellar\.(0|[1-9]\d*)\.(G[A-Z2-7]{55})$/;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Tag of claim versions: `npm install <name>` keeps following `latest`. */
export const CLAIM_TAG = "stellar";

/** What an author states by publishing a claim version. */
export interface Claim {
  sequence: number;
  address: string;
}

/** Tells whether a text is the address of a Stellar account, checksum included. */
export function isAccountAddress(address: string): boolean {
  // The second letter ends the byte that makes it an account: only four are possible.
  if (!/^G[A-D][A-Z2-7]{54}$/.test(address)) return false;
  const bytes = decodeBase32(address);
  const checksum = bytes[33]! | (bytes[34]! << 8);
  return checksum === crc16(bytes.slice(0, 33));
}

/** Reads base32 whose length leaves no partial byte, as the 35 bytes of an address. */
function decodeBase32(text: string): number[] {
  const bytes: number[] = [];
  let pending = 0;
  let bits = 0;
  for (const letter of text) {
    pending = (pending << 5) | BASE32.indexOf(letter);
    bits += 5;
    if (bits < 8) continue;
    bits -= 8;
    bytes.push(pending >> bits);
    pending &= (1 << bits) - 1;
  }
  return bytes;
}

/** The checksum of Stellar addresses, CRC-16/XMODEM: it finds typing errors, and protects from nothing else. */
function crc16(bytes: number[]): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return crc;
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
