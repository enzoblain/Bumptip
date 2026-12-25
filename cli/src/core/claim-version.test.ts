import assert from "node:assert/strict";
import { test } from "node:test";
import examples from "../../../contracts/claims.json" with { type: "json" };
import { formatClaimVersion, looksLikeClaim, parseClaimVersion } from "./claim-version.ts";

const address = examples.claims[0]!.payout;

test("builds and reads the claims the contract accepts", () => {
  for (const { version, sequence, payout } of examples.claims) {
    assert.deepEqual(parseClaimVersion(version), { sequence, address: payout });
    assert.equal(formatClaimVersion({ sequence, address: payout }), version);
  }
});

test("ignores the versions the contract refuses", () => {
  for (const version of examples.refused.versions) {
    assert.equal(parseClaimVersion(version), null, version);
  }
});

test("ignores an address with one letter changed", () => {
  const version = formatClaimVersion({ sequence: 1, address });
  const altered = `${version.slice(0, -1)}${version.endsWith("A") ? "B" : "A"}`;
  assert.equal(parseClaimVersion(altered), null);
  assert.ok(looksLikeClaim(altered));
});

test("refuses to build a claim from invalid values", () => {
  for (const sequence of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => formatClaimVersion({ sequence, address }), /sequence/);
  }
  for (const invalid of ["GABC", address.toLowerCase(), `${address} `]) {
    assert.throws(() => formatClaimVersion({ sequence: 1, address: invalid }), /address/);
  }
});
