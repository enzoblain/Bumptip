import assert from "node:assert/strict";
import { test } from "node:test";
import { StrKey } from "@stellar/stellar-sdk/base";
import examples from "../../../contracts/claims.json" with { type: "json" };
import { formatClaimVersion, isAccountAddress, looksLikeClaim, parseClaimVersion } from "./claim-version.ts";

const address = examples.claims[0]!.payout;

test("builds and reads the shared claims, those whose number is out of reach included", () => {
  for (const { version, sequence, payout } of [...examples.claims, ...examples.formatOnly]) {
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

test("accepts the same addresses as the Stellar SDK", () => {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  for (let index = 0; index < 200; index++) {
    // The same keys at each run, spread over every byte.
    const key = Buffer.from(Array.from({ length: 32 }, (_, at) => (index * 73 + at * at * 31 + (index * at) % 251) % 256));
    const account = StrKey.encodeEd25519PublicKey(key);
    assert.equal(isAccountAddress(account), true, account);
    // Each place in turn, with a letter that is another one.
    const place = index % account.length;
    const letter = letters[(letters.indexOf(account[place]!) + 1 + (index % 31)) % 32]!;
    const altered = account.slice(0, place) + letter + account.slice(place + 1);
    assert.equal(StrKey.isValidEd25519PublicKey(altered), false);
    assert.equal(isAccountAddress(altered), false, altered);

    for (const other of [StrKey.encodeContract(key), StrKey.encodePreAuthTx(key), `${account}\n`, `${account}A`, account.slice(1), account.toLowerCase()]) {
      assert.equal(isAccountAddress(other), false, other);
    }
  }
  assert.equal(isAccountAddress(""), false);
  // Right letters and checksum, but not the type of an account.
  assert.equal(isAccountAddress("GEDQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQPOLF"), false);
});
