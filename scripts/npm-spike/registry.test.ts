import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  derToRaw,
  isValidProof,
  proveVersion,
  toLowS,
  type PublishedVersion,
  type RegistryKey,
} from "./registry.ts";

// Shared with the contract's tests, so that both sides agree on the format.
const FIXTURE = JSON.parse(
  readFileSync(new URL("../../contracts/npm-signature.json", import.meta.url), "utf8"),
) as {
  published: PublishedVersion;
  registryKey: RegistryKey;
  contract: Record<"publicKey" | "message" | "signature" | "highSSignature", string>;
};
const { published: EXPRESS, registryKey: KEY, contract: EXPECTED } = FIXTURE;

test("proves a version npm signed", () => {
  const proof = proveVersion(EXPRESS, [KEY]);
  assert.equal(proof.publicKey.toString("hex"), EXPECTED.publicKey);
  assert.equal(proof.message.toString("hex"), EXPECTED.message);
  assert.equal(proof.signature.toString("hex"), EXPECTED.signature);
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
  const highS = Buffer.from(EXPECTED.highSSignature, "hex");
  assert.deepEqual(toLowS(highS), signature);
  assert.deepEqual(toLowS(signature), signature);
});

test("rejects malformed DER signatures", () => {
  const der = Buffer.from(EXPRESS.signatures[0]!.sig, "base64");
  assert.throws(() => derToRaw(der.subarray(0, -1)), /Malformed/);
  assert.throws(() => derToRaw(Buffer.concat([der, Buffer.from([0])])), /Malformed/);
  assert.throws(() => derToRaw(Buffer.alloc(0)), /Malformed/);
});
