import assert from "node:assert/strict";
import { test } from "node:test";
import { formatClaimVersion, parseClaimVersion } from "./claim-version.ts";
import { TEST_PACKAGE } from "./test-package.ts";

const { address } = TEST_PACKAGE;

test("a claim version survives a round trip", () => {
  const version = formatClaimVersion({ sequence: 12, address });
  assert.equal(version, `0.0.0-stellar.12.${address}`);
  assert.deepEqual(parseClaimVersion(version), { sequence: 12, address });
});

test("refuses to build a claim from invalid values", () => {
  assert.throws(() => formatClaimVersion({ sequence: -1, address }), /sequence/);
  assert.throws(() => formatClaimVersion({ sequence: 1.5, address }), /sequence/);
  assert.throws(() => formatClaimVersion({ sequence: 1, address: "GABC" }), /address/);
});

test("ignores versions that are not claims", () => {
  const mistyped = `${address.slice(0, -1)}A`;
  for (const version of [
    "5.3.0",
    `1.0.0-stellar.1.${address}`,
    `0.0.0-stellar.01.${address}`,
    `0.0.0-stellar.1.${mistyped}`,
    `0.0.0-stellar.1.${address}.extra`,
  ]) {
    assert.equal(parseClaimVersion(version), null, version);
  }
});
