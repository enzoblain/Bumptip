import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";

const REGISTRY = "https://registry.npmjs.org";
const P256_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

/** One entry of the registry's public key list. */
export interface RegistryKey {
  keyid: string;
  key: string;
  expires: string | null;
}

/** A published version, reduced to what its signature check needs. */
export interface PublishedVersion {
  name: string;
  version: string;
  integrity: string;
  tarball: string;
  publishedAt: string;
  signatures: { keyid: string; sig: string }[];
  distTags: Record<string, string>;
}

/** Arguments of `verify_npm_signature`, in the contract deployed for the spike. */
export interface ContractProof {
  publicKey: Buffer;
  message: Buffer;
  signature: Buffer;
}

interface Packument {
  name: string;
  "dist-tags": Record<string, string>;
  time: Record<string, string>;
  versions: Record<
    string,
    {
      name: string;
      version: string;
      dist: Pick<PublishedVersion, "integrity" | "tarball" | "signatures">;
    }
  >;
}

/** Downloads the registry's signing keys, expired ones included. */
export async function fetchRegistryKeys(): Promise<RegistryKey[]> {
  const response = await fetchOk(`${REGISTRY}/-/npm/v1/keys`);
  return ((await response.json()) as { keys: RegistryKey[] }).keys;
}

/** Looks up a published version; returns null when the package or the version does not exist. */
export async function fetchVersion(
  name: string,
  version: string,
): Promise<PublishedVersion | null> {
  const response = await fetch(`${REGISTRY}/${name.replace("/", "%2F")}`, {
    // A version published seconds ago must not be hidden by a cached answer.
    headers: { "cache-control": "no-cache" },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`npm registry answered ${response.status} for ${name}`);
  const packument = (await response.json()) as Packument;
  const manifest = packument.versions[version];
  if (!manifest) return null;
  return {
    name: manifest.name,
    version: manifest.version,
    integrity: manifest.dist.integrity,
    tarball: manifest.dist.tarball,
    publishedAt: packument.time[version] ?? "",
    signatures: manifest.dist.signatures ?? [],
    distTags: packument["dist-tags"],
  };
}

/** Downloads a version's tarball and returns its integrity string. */
export async function fetchTarballIntegrity(tarball: string): Promise<string> {
  const response = await fetchOk(tarball);
  const hash = createHash("sha512").update(Buffer.from(await response.arrayBuffer()));
  return `sha512-${hash.digest("base64")}`;
}

/** The text npm signs for a version. */
export function signedMessage(name: string, version: string, integrity: string): string {
  return `${name}@${version}:${integrity}`;
}

/**
 * Checks a version's registry signature and converts it to the form the contract takes.
 *
 * @throws if no signature matches a key that was valid at publication, or if it does not verify.
 */
export function proveVersion(published: PublishedVersion, keys: RegistryKey[]): ContractProof {
  for (const { keyid, sig } of published.signatures) {
    const key = keys.find((candidate) => candidate.keyid === keyid);
    if (!key || !wasValidAt(key, published.publishedAt)) continue;

    const publicKey = createPublicKey({
      key: Buffer.from(key.key, "base64"),
      format: "der",
      type: "spki",
    });
    const proof: ContractProof = {
      publicKey: sec1Point(publicKey),
      message: Buffer.from(
        signedMessage(published.name, published.version, published.integrity),
      ),
      signature: toLowS(derToRaw(Buffer.from(sig, "base64"))),
    };
    if (!isValidProof(proof)) {
      throw new Error(`Invalid registry signature for ${published.name}@${published.version}`);
    }
    return proof;
  }
  throw new Error(
    `No signature by a known, valid npm key on ${published.name}@${published.version}`,
  );
}

/** Repeats off chain the check the contract makes, except its low-S requirement. */
export function isValidProof({ publicKey, message, signature }: ContractProof): boolean {
  const key = createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: publicKey.subarray(1, 33).toString("base64url"),
      y: publicKey.subarray(33).toString("base64url"),
    },
    format: "jwk",
  });
  return verify("sha256", message, { key, dsaEncoding: "ieee-p1363" }, signature);
}

/** Replaces `s` by `n - s` when it is in the upper half, which Soroban rejects. */
export function toLowS(signature: Buffer): Buffer {
  const s = BigInt(`0x${signature.toString("hex", 32)}`);
  if (s <= P256_ORDER / 2n) return signature;
  const lowS = (P256_ORDER - s).toString(16).padStart(64, "0");
  return Buffer.concat([signature.subarray(0, 32), Buffer.from(lowS, "hex")]);
}

/** Converts a DER ECDSA signature to `r || s`, 32 bytes each. */
export function derToRaw(der: Buffer): Buffer {
  if (der[0] !== 0x30 || der[1] !== der.length - 2) throw new Error("Malformed DER signature");
  const r = readDerInteger(der, 2);
  const s = readDerInteger(der, r.end);
  if (s.end !== der.length) throw new Error("Malformed DER signature");
  return Buffer.concat([r.value, s.value]);
}

function readDerInteger(der: Buffer, offset: number): { value: Buffer; end: number } {
  const start = offset + 2;
  const end = start + (der[offset + 1] ?? 0);
  if (der[offset] !== 0x02 || end === start || end > der.length) {
    throw new Error("Malformed DER signature");
  }
  const hex = BigInt(`0x${der.toString("hex", start, end)}`).toString(16).padStart(64, "0");
  if (hex.length > 64) throw new Error("Malformed DER signature");
  return { value: Buffer.from(hex, "hex"), end };
}

function sec1Point(key: KeyObject): Buffer {
  const { x, y } = key.export({ format: "jwk" });
  if (!x || !y) throw new Error("The registry key is not an elliptic curve key");
  return Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(x, "base64url"),
    Buffer.from(y, "base64url"),
  ]);
}

function wasValidAt(key: RegistryKey, publishedAt: string): boolean {
  return key.expires === null || Date.parse(publishedAt) < Date.parse(key.expires);
}

async function fetchOk(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}
