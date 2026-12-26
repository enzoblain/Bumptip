import { toBase64, type Bytes } from "./bytes.ts";
import { parseClaimVersion, type Claim } from "./claim-version.ts";
import { isRecord } from "./json.ts";
import { isVersion } from "./package-spec.ts";
import { ConnectionError, UserError } from "./user-error.ts";

const MEGABYTE = 1024 * 1024;
// The largest package documents weigh around 100 MB.
const MAX_BODY = 256 * MEGABYTE;
const TIMEOUT = 120_000;
const INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;
const KEYID = /^SHA256:[A-Za-z0-9+/=]{1,64}$/;
const BASE64 = /^[A-Za-z0-9+/]{1,1024}={0,2}$/;

/** Where packages are read from. Its answers are never trusted before their signature is checked. */
export interface Registry {
  url: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
}

/** The public npm registry. */
export const NPM_REGISTRY: Registry = {
  url: "https://registry.npmjs.org",
  // Called as a plain function: browsers refuse a detached `fetch` with another `this`.
  fetch: (url, init) => fetch(url, init),
};

/** One entry of the registry's public key list. */
export interface RegistryKey {
  keyid: string;
  key: string;
  expires: string | null;
}

/** A version as its own document describes it, without its publication date. */
export interface VersionManifest {
  name: string;
  version: string;
  integrity: string;
  tarball: string;
  signatures: { keyid: string; sig: string }[];
}

/** A published version, reduced to what its signature check needs. */
export interface PublishedVersion extends VersionManifest {
  publishedAt: string;
}

/** What the registry says about a package. */
export interface Package {
  name: string;
  distTags: Record<string, string>;
  /** Every version number ever used: npm never lets one be used again, even once removed. */
  usedVersions: string[];
  /** Raw version documents, to read with {@link readVersion}. */
  versions: Record<string, unknown>;
}

/** A published claim version. */
export interface PublishedClaim extends Claim {
  version: string;
}

/** Downloads the registry's signing keys, expired ones included. */
export async function fetchRegistryKeys(registry: Registry): Promise<RegistryKey[]> {
  const body = await fetchJson(registry, `${registry.url}/-/npm/v1/keys`);
  const keys = isRecord(body) ? body["keys"] : null;
  if (!Array.isArray(keys)) throw malformed("its list of signing keys");
  return keys.filter(isRegistryKey);
}

/**
 * Reads the latest version of a package, as its publisher wrote it. Returns
 * null when it cannot be installed from the registry, private ones included.
 *
 * Only one small version document. It also has CORS headers when the package
 * is missing, unlike the full document of a scoped package, whose 404 a
 * browser cannot tell from a lost connection (checked on 2026-12-25).
 */
export async function fetchLatest(
  registry: Registry,
  name: string,
): Promise<Record<string, unknown> | null> {
  const body = await fetchJson(registry, `${registry.url}/${encodeURIComponent(name)}/latest`);
  if (body !== null && !isRecord(body)) throw malformed(name);
  return body;
}

/**
 * Reads the claim a package's tag points to; returns null when there is none.
 *
 * One small document, when a whole package can weigh over 25 MB. A claim
 * published under another tag is not seen.
 */
export async function fetchTaggedClaim(
  registry: Registry,
  name: string,
  tag: string,
): Promise<{ claim: PublishedClaim; manifest: VersionManifest } | null> {
  const body = await fetchJson(
    registry,
    `${registry.url}/${encodeURIComponent(name)}/${encodeURIComponent(tag)}`,
  );
  if (body === null) return null;
  const version = isRecord(body) ? body["version"] : null;
  if (typeof version !== "string") throw malformed(name);
  const claim = parseClaimVersion(version);
  return claim && { claim: { ...claim, version }, manifest: readManifest(name, version, body) };
}

/** Looks up a package; returns null when the registry does not know it. */
export async function fetchPackage(registry: Registry, name: string): Promise<Package | null> {
  const body = await fetchJson(registry, `${registry.url}/${encodeURIComponent(name)}`);
  return body === null ? null : readPackage(name, body);
}

/** Checks the shape of a package document and that it is about the requested package. */
export function readPackage(name: string, body: unknown): Package {
  if (!isRecord(body) || body["name"] !== name) throw malformed(name);
  // A package whose versions were all removed has neither versions nor tags.
  const { versions = {}, time = {}, "dist-tags": tags = {} } = body;
  if (!isRecord(versions) || !isRecord(time) || !isRecord(tags)) throw malformed(name);
  return {
    name,
    distTags: Object.fromEntries(
      Object.entries(tags).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string" && isVersion(entry[1]),
      ),
    ),
    usedVersions: [...new Set([...Object.keys(versions), ...Object.keys(time)])],
    versions: Object.fromEntries(
      Object.entries(versions).map(([version, manifest]) => [
        version,
        { manifest, publishedAt: Object.hasOwn(time, version) ? time[version] : null },
      ]),
    ),
  };
}

/** Reads one version; returns null when it is not published. */
export function readVersion(
  { name, versions }: Package,
  version: string,
): PublishedVersion | null {
  if (!Object.hasOwn(versions, version)) return null;
  const { manifest, publishedAt } = versions[version] as Record<string, unknown>;
  const read = readManifest(name, version, manifest);
  if (typeof publishedAt !== "string" || Number.isNaN(Date.parse(publishedAt))) {
    throw malformed(`${name}@${version}`);
  }
  return { ...read, publishedAt: new Date(publishedAt).toISOString() };
}

/** Checks the shape of a version document and that it is about the requested version. */
function readManifest(name: string, version: string, manifest: unknown): VersionManifest {
  const label = `${name}@${version}`;
  const dist = isRecord(manifest) ? manifest["dist"] : null;
  if (!isRecord(manifest) || !isRecord(dist)) throw malformed(label);
  if (manifest["name"] !== name || manifest["version"] !== version) throw malformed(label);

  const { integrity, tarball, signatures = [] } = dist;
  if (typeof tarball !== "string" || !Array.isArray(signatures)) throw malformed(label);
  if (typeof integrity !== "string" || !INTEGRITY.test(integrity)) {
    throw new UserError(
      `${label} has no SHA-512 integrity, so its signature cannot be checked. Old versions are in this case: try a newer one.`,
    );
  }
  return {
    name,
    version,
    integrity,
    tarball,
    signatures: signatures.filter(isSignature),
  };
}

/** Lists the published claims of a package, the largest number first. */
export function listClaims({ versions }: Package): PublishedClaim[] {
  return Object.keys(versions)
    .flatMap((version) => {
      const claim = parseClaimVersion(version);
      return claim ? [{ ...claim, version }] : [];
    })
    .sort((a, b) => b.sequence - a.sequence);
}

/** Downloads a version's tarball and returns its integrity string. */
export async function fetchTarballIntegrity(
  registry: Registry,
  { name, version, tarball }: PublishedVersion,
): Promise<string> {
  // The address comes from the registry's answer: it must not send us elsewhere.
  if (!URL.canParse(tarball) || new URL(tarball).origin !== new URL(registry.url).origin) {
    throw new UserError(`${name}@${version} points to a file outside ${registry.url}: not fetched.`);
  }
  const body = await fetchBody(registry, tarball);
  if (!body) throw new UserError(`The registry does not have the file of ${name}@${version}.`);
  return integrityOf(body);
}

/** Computes the integrity string of a file. */
export async function integrityOf(file: Bytes): Promise<string> {
  return `sha512-${toBase64(new Uint8Array(await crypto.subtle.digest("SHA-512", file)))}`;
}

async function fetchJson(registry: Registry, url: string): Promise<unknown> {
  const body = await fetchBody(registry, url);
  if (!body) return null;
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw malformed("something that is not JSON");
  }
}

/** Returns null when the registry answers 404. */
async function fetchBody(registry: Registry, url: string): Promise<Bytes | null> {
  try {
    const response = await registry.fetch(url, {
      // A version published seconds ago must not be hidden by a cached answer.
      cache: "no-cache",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new ConnectionError(`The registry answered ${response.status}. Try again in a minute.`);
    }
    return await readLimited(response);
  } catch (error) {
    if (error instanceof UserError) throw error;
    throw new ConnectionError(`Could not read ${registry.url}. Check your connection and try again.`, {
      cause: error,
    });
  }
}

async function readLimited(response: Response): Promise<Bytes> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (const reader = response.body!.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > MAX_BODY) {
      await reader.cancel();
      throw new UserError(`The registry sent more than ${MAX_BODY / MEGABYTE} MB: stopped.`);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
}

function malformed(subject: string): UserError {
  return new UserError(
    `The registry's answer for ${subject} does not have the expected form: nothing in it was used. Try again later.`,
  );
}

function isSignature(value: unknown): value is { keyid: string; sig: string } {
  return isRecord(value) && isMatch(value["keyid"], KEYID) && isMatch(value["sig"], BASE64);
}

function isRegistryKey(value: unknown): value is RegistryKey {
  return (
    isRecord(value) &&
    value["keytype"] === "ecdsa-sha2-nistp256" &&
    isMatch(value["keyid"], KEYID) &&
    isMatch(value["key"], BASE64) &&
    (value["expires"] === null ||
      (typeof value["expires"] === "string" && !Number.isNaN(Date.parse(value["expires"]))))
  );
}

function isMatch(value: unknown, pattern: RegExp): value is string {
  return typeof value === "string" && pattern.test(value);
}
