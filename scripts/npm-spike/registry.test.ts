import assert from "node:assert/strict";
import { test } from "node:test";
import {
  derToRaw,
  isValidProof,
  proveVersion,
  toLowS,
  type PublishedVersion,
  type RegistryKey,
} from "./registry.ts";

// Real answers of the npm registry, so that the tests run offline.
const KEY: RegistryKey = {
  keyid: "SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U",
  key: "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEY6Ya7W++7aUPzvMTrezH6Ycx3c+HOKYCcNGybJZSCJq/fd7Qa8uuAKtdIkUQtQiEKERhAmE5lMMJhP8OkDOa2g==",
  expires: null,
};
const EXPRESS: PublishedVersion = {
  name: "express",
  version: "5.3.0",
  integrity:
    "sha512-qCqy1xSoaugxOD4IVHb1ZWdkvCF2W3aE2okKouWj8VwJ+ztskSiXoBnCSJqfKT+cVPJhuJqe9YLbY425+Zh00g==",
  tarball: "https://registry.npmjs.org/express/-/express-5.3.0.tgz",
  publishedAt: "2026-10-09T12:56:54.505Z",
  signatures: [
    {
      keyid: KEY.keyid,
      sig: "MEQCICHxm5Q3ouMkRSvPzBL4cd1e1inNV4jvmEskclN0pLl5AiAA2D5Tc8x4V1F3mmyvA+cVgJs6yQiGwONT44JG+yX29A==",
    },
  ],
  distTags: { latest: "5.3.0" },
};
const HIGH_S = "ff27c1ab8c3387a9ae88659350fc18ea3c4bbfe49e90dda19fd6487c013d2e5d";

test("proves a version npm signed", () => {
  const proof = proveVersion(EXPRESS, [KEY]);
  assert.equal(proof.publicKey.length, 65);
  assert.equal(proof.signature.length, 64);
  assert.ok(isValidProof(proof));
});

test("refuses a version whose signed fields changed", () => {
  for (const change of [{ name: "expresz" }, { version: "5.3.1" }, { integrity: "sha512-AA==" }]) {
    assert.throws(() => proveVersion({ ...EXPRESS, ...change }, [KEY]), /Invalid registry/);
  }
});

test("refuses a key that is unknown or had expired at publication", () => {
  assert.throws(() => proveVersion(EXPRESS, []), /No signature by a known/);
  const expired = { ...KEY, expires: "2026-10-09T00:00:00.000Z" };
  assert.throws(() => proveVersion(EXPRESS, [expired]), /No signature by a known/);
  const stillValid = { ...KEY, expires: "2026-10-10T00:00:00.000Z" };
  assert.ok(proveVersion(EXPRESS, [stillValid]));
});

test("normalizes a high-S signature to the form Soroban accepts", () => {
  const { signature } = proveVersion(EXPRESS, [KEY]);
  const highS = Buffer.concat([signature.subarray(0, 32), Buffer.from(HIGH_S, "hex")]);
  assert.deepEqual(toLowS(highS), signature);
  assert.deepEqual(toLowS(signature), signature);
});

test("rejects malformed DER signatures", () => {
  const der = Buffer.from(EXPRESS.signatures[0]!.sig, "base64");
  assert.throws(() => derToRaw(der.subarray(0, -1)), /Malformed/);
  assert.throws(() => derToRaw(Buffer.concat([der, Buffer.from([0])])), /Malformed/);
  assert.throws(() => derToRaw(Buffer.alloc(0)), /Malformed/);
});
