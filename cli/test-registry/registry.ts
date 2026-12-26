/**
 * TEST DATA: a fake npm registry in one local file, signed with a fake key.
 *
 * It lets a claim run end to end on testnet without npm. Only the test
 * contract of `contracts/deployments.json` trusts its key, which anyone can
 * derive from the public label below: that is why it is not a secret.
 */
import { createECDH, createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Registry } from "../src/core/registry.ts";
import { signedMessage } from "../src/core/signature.ts";
import { UserError } from "../src/core/user-error.ts";

/** Same label as `fake_registry_key` in soroban/src/test/setup.rs. */
const FAKE_KEY_LABEL = "bumptip fake npm registry key";
const FILE = join(import.meta.dirname, "dist", "registry.json");
// `.invalid` never resolves: these addresses cannot reach a real server.
const URL_BASE = "https://fake-npm-registry.invalid";

interface TestPackage {
  name: string;
  "dist-tags": Record<string, string>;
  time: Record<string, string>;
  versions: Record<string, { name: string; version: string; dist: object }>;
}

/** Answers by address: documents as they are, files in base64. */
export type Answers = Record<string, object | string>;

/** A packed version, ready to be "published". */
export interface PackedVersion {
  name: string;
  version: string;
  tag: string;
  tarball: Buffer;
}

/** Serves the local file in place of npm. */
export const TEST_REGISTRY: Registry = {
  url: URL_BASE,
  fetch: async (url) => answer(readAnswers(), url),
};

/** Replies as the registry would, from a set of answers. */
export function answer(answers: Answers, url: string): Response {
  if (!Object.hasOwn(answers, url)) return new Response("Not found", { status: 404 });
  const body = answers[url]!;
  return new Response(typeof body === "string" ? Buffer.from(body, "base64") : JSON.stringify(body));
}

/** Returns a registry without any package. */
export function emptyRegistry(): Answers {
  const { publicKey, keyid } = fakeKey();
  return {
    [`${URL_BASE}/-/npm/v1/keys`]: {
      keys: [
        {
          keyid,
          keytype: "ecdsa-sha2-nistp256",
          scheme: "ecdsa-sha2-nistp256",
          key: publicKey.toString("base64"),
          expires: null,
        },
      ],
    },
  };
}

/**
 * Adds a version to a registry, signed with the fake key.
 *
 * @throws if the version exists: npm never lets one be published twice.
 */
export function publish(answers: Answers, { name, version, tag, tarball }: PackedVersion): Answers {
  const address = `${URL_BASE}/${encodeURIComponent(name)}`;
  const existing = answers[address] as TestPackage | undefined;
  if (existing && Object.hasOwn(existing.versions, version)) {
    throw new UserError(`${name}@${version} is already in the test registry.`);
  }
  const integrity = `sha512-${createHash("sha512").update(tarball).digest("base64")}`;
  const { privateKey, keyid } = fakeKey();
  const sig = sign("sha256", Buffer.from(signedMessage(name, version, integrity)), privateKey);
  const file = `${address}/-/${version}.tgz`;
  const updated: TestPackage = {
    name,
    "dist-tags": { ...existing?.["dist-tags"], [tag]: version },
    time: { ...existing?.time, [version]: new Date().toISOString() },
    versions: {
      ...existing?.versions,
      [version]: {
        name,
        version,
        dist: { integrity, tarball: file, signatures: [{ keyid, sig: sig.toString("base64") }] },
      },
    },
  };
  return { ...answers, [address]: updated, [file]: tarball.toString("base64") };
}

/** Reads the local registry file. */
export function readAnswers(): Answers {
  try {
    return JSON.parse(readFileSync(FILE, "utf8")) as Answers;
  } catch {
    throw new UserError("There is no test registry yet. Create it with `npm run test-registry`.");
  }
}

/** Writes the local registry file and returns its path. */
export function writeAnswers(answers: Answers): string {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, `${JSON.stringify(answers, null, 2)}\n`);
  return FILE;
}

function fakeKey() {
  const scalar = createHash("sha256").update(FAKE_KEY_LABEL).digest();
  const curve = createECDH("prime256v1");
  curve.setPrivateKey(scalar);
  const point = curve.getPublicKey();
  const privateKey = createPrivateKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      d: scalar.toString("base64url"),
      x: point.subarray(1, 33).toString("base64url"),
      y: point.subarray(33).toString("base64url"),
    },
  });
  const publicKey = createPublicKey(privateKey).export({ format: "der", type: "spki" });
  return {
    privateKey,
    publicKey,
    // npm computes its key ids the same way.
    keyid: `SHA256:${createHash("sha256").update(publicKey).digest("base64").replace(/=+$/, "")}`,
  };
}
