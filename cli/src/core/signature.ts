import { fromBase64, fromHex, toHex, utf8, type Bytes } from "./bytes.ts";
import type { PublishedVersion, RegistryKey, VersionManifest } from "./registry.ts";

const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P256 = { name: "ECDSA", namedCurve: "P-256" };

/** A registry signature that verifies, in the form the contract takes. */
export interface Proof {
  keyid: string;
  /** Uncompressed SEC1 point, 65 bytes. */
  publicKey: Bytes;
  message: Bytes;
  /** `r || s` with a low `s`, 64 bytes. */
  signature: Bytes;
}

/** The text npm signs for a version. */
export function signedMessage(name: string, version: string, integrity: string): string {
  return `${name}@${version}:${integrity}`;
}

/**
 * Checks a version's registry signatures, and converts one that verifies to
 * the form the contract takes. npm can list several, even by the same key.
 *
 * @param preferred - the key the contract holds, as an uncompressed SEC1
 * point: a signature by another key is only returned when none is by this one.
 * @throws if no signature by a key that was valid at publication verifies.
 */
export async function proveVersion(
  published: PublishedVersion,
  keys: RegistryKey[],
  preferred?: Bytes,
): Promise<Proof> {
  const label = `${published.name}@${published.version}`;
  const proofs: Proof[] = [];
  let failure = new Error(`No signature by a known, valid npm key on ${label}`);
  for (const { keyid, sig } of published.signatures) {
    const key = keys.find((candidate) => candidate.keyid === keyid);
    if (!key || !wasValidAt(key, published.publishedAt)) continue;
    try {
      const proof: Proof = {
        keyid,
        publicKey: await sec1Point(key),
        message: utf8(signedMessage(published.name, published.version, published.integrity)),
        signature: toLowS(derToRaw(fromBase64(sig))),
      };
      if (!(await isValidProof(proof))) throw new Error(`Invalid registry signature for ${label}`);
      proofs.push(proof);
    } catch (error) {
      // Another signature may still prove the version.
      failure = error as Error;
    }
  }
  const wanted = preferred && toHex(preferred);
  const proof = proofs.find(({ publicKey }) => toHex(publicKey) === wanted) ?? proofs[0];
  if (!proof) throw failure;
  return proof;
}

/**
 * Tells whether one of a version's signatures verifies with a given key, such
 * as the one the contract holds: a browser cannot read npm's own key list.
 *
 * @param publicKey - an uncompressed SEC1 point.
 */
export async function isSignedWith(published: VersionManifest, publicKey: Bytes): Promise<boolean> {
  const message = utf8(signedMessage(published.name, published.version, published.integrity));
  for (const { sig } of published.signatures) {
    try {
      const signature = toLowS(derToRaw(fromBase64(sig)));
      if (await isValidProof({ publicKey, message, signature })) return true;
    } catch {
      // A malformed signature proves nothing: look at the next one.
    }
  }
  return false;
}

/** Repeats off chain the check the contract makes, except its low-S requirement. */
export async function isValidProof({
  publicKey,
  message,
  signature,
}: Omit<Proof, "keyid">): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", publicKey, P256, false, ["verify"]);
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signature, message);
}

/** Replaces `s` by `n - s` when it is in the upper half, which Soroban rejects. */
export function toLowS(signature: Bytes): Bytes {
  const r = toHex(signature.subarray(0, 32));
  const s = BigInt(`0x${toHex(signature.subarray(32))}`);
  if (s <= P256_ORDER / 2n || s >= P256_ORDER) return signature;
  return fromHex(r + (P256_ORDER - s).toString(16).padStart(64, "0"));
}

/**
 * Converts a DER ECDSA signature to `r || s`, 32 bytes each.
 *
 * Written here because browsers only verify `r || s`, and nothing among the
 * dependencies converts to it. Takes only the one encoding DER allows.
 *
 * @throws if the signature has any other form.
 */
export function derToRaw(der: Bytes): Bytes {
  if (der[0] !== 0x30 || der[1] !== der.length - 2) throw new Error("Malformed DER signature");
  const r = readDerInteger(der, 2);
  const s = readDerInteger(der, r.end);
  if (s.end !== der.length) throw new Error("Malformed DER signature");
  return fromHex(r.hex + s.hex);
}

function readDerInteger(der: Bytes, offset: number): { hex: string; end: number } {
  const start = offset + 2;
  const end = start + (der[offset + 1] ?? 0);
  const [first = 0, second = 0] = der.subarray(start, end);
  const isNegative = first >= 0x80;
  const isPadded = end - start > 1 && first === 0 && second < 0x80;
  if (der[offset] !== 0x02 || end === start || end > der.length || isNegative || isPadded) {
    throw new Error("Malformed DER signature");
  }
  const hex = BigInt(`0x${toHex(der.subarray(start, end))}`).toString(16).padStart(64, "0");
  if (hex.length > 64) throw new Error("Malformed DER signature");
  return { hex, end };
}

async function sec1Point({ key, keyid }: RegistryKey): Promise<Bytes> {
  try {
    const imported = await crypto.subtle.importKey("spki", fromBase64(key), P256, true, ["verify"]);
    return new Uint8Array(await crypto.subtle.exportKey("raw", imported));
  } catch {
    throw new Error(`The registry key ${keyid} is not a P-256 key`);
  }
}

function wasValidAt(key: RegistryKey, publishedAt: string): boolean {
  return key.expires === null || Date.parse(publishedAt) < Date.parse(key.expires);
}
