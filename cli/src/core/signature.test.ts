import assert from "node:assert/strict";
import { test } from "node:test";
import examples from "../../../contracts/claims.json" with { type: "json" };
import npm from "../../../contracts/npm-signature.json" with { type: "json" };
import wycheproof from "../../../contracts/wycheproof-p256.json" with { type: "json" };
import { fromBase64, fromHex, toHex, utf8, type Bytes } from "./bytes.ts";
import { derToRaw, isSignedWith, isValidProof, proveVersion, signedMessage, toLowS } from "./signature.ts";

const { published: EXPRESS, registryKey: KEY, contract: EXPECTED } = npm;

test("proves a version npm signed", async () => {
  const proof = await proveVersion(EXPRESS, [KEY]);
  assert.equal(toHex(proof.publicKey), EXPECTED.publicKey);
  assert.equal(toHex(proof.message), EXPECTED.message);
  assert.equal(toHex(proof.signature), EXPECTED.signature);
});

test("refuses a version whose signed fields changed", async () => {
  for (const change of [{ name: "expresz" }, { version: "5.3.1" }, { integrity: "sha512-AA==" }]) {
    await assert.rejects(proveVersion({ ...EXPRESS, ...change }, [KEY]), /Invalid registry/);
  }
});

test("refuses a key that is unknown, expired at publication or malformed", async () => {
  await assert.rejects(proveVersion(EXPRESS, []), /No signature by a known/);
  const expired = { ...KEY, expires: "2026-10-09T00:00:00.000Z" };
  await assert.rejects(proveVersion(EXPRESS, [expired]), /No signature by a known/);
  assert.ok(await proveVersion(EXPRESS, [{ ...KEY, expires: "2026-10-10T00:00:00.000Z" }]));
  await assert.rejects(proveVersion(EXPRESS, [{ ...KEY, key: "AAAA" }]), /not a P-256 key/);
});

test("agrees with the contract on its example claims", async () => {
  const publicKey = fromHex(examples.registryPublicKey);
  const isSigned = (name: string, version: string, integrity: string, signature: string) =>
    isValidProof({
      publicKey,
      message: utf8(signedMessage(name, version, integrity)),
      signature: fromHex(signature),
    });
  const other = examples.claims[1]!.payout;
  for (const { package: name, version, integrity, payout, signature } of [...examples.claims, ...examples.formatOnly]) {
    assert.ok(await isSigned(name, version, integrity, signature));
    assert.ok(!(await isSigned(`${name}x`, version, integrity, signature)), "wrong name");
    const altered = payout === other ? `${version.slice(0, -1)}A` : version.replace(payout, other);
    assert.ok(!(await isSigned(name, altered, integrity, signature)), "altered address");
    const tampered = integrity.replace("sha512-q", "sha512-r");
    assert.ok(!(await isSigned(name, version, tampered, signature)), "tampered integrity");
  }
});

test("normalizes a high-S signature to the form Soroban accepts", () => {
  const low = fromHex(EXPECTED.signature);
  assert.deepEqual(toLowS(fromHex(EXPECTED.highSSignature)), low);
  assert.deepEqual(toLowS(low), low);
});

test("pads short DER integers and drops their sign byte", () => {
  const raw = derToRaw(Uint8Array.of(0x30, 0x07, 0x02, 0x01, 0x05, 0x02, 0x02, 0x00, 0x80));
  assert.equal(toHex(raw), "05".padStart(64, "0") + "80".padStart(64, "0"));
});

test("rejects malformed DER signatures", () => {
  const der = fromBase64(EXPRESS.signatures[0]!.sig);
  const oversized = Uint8Array.of(0x30, 0x26, 0x02, 0x21, ...Array(33).fill(1), 0x02, 0x01, 0x01);
  const cases: Bytes[] = [
    new Uint8Array(),
    der.slice(0, -1),
    Uint8Array.of(...der, 0),
    Uint8Array.of(0x30, 0x02, 0x02, 0x00),
    Uint8Array.of(0x30, 0x03, 0x02, 0x7f, 0x01),
    oversized,
  ];
  for (const malformed of cases) assert.throws(() => derToRaw(malformed), /Malformed/);
});

test("agrees with the public Wycheproof vectors on DER signatures", async () => {
  // `s` and `n - s` add up to the order of the curve.
  const order = BigInt(`0x${EXPECTED.highSSignature.slice(64)}`) + BigInt(`0x${EXPECTED.signature.slice(64)}`);
  for (const { tcId, comment, point, msg, sig, result } of wycheproof.signatures) {
    const label = `${tcId}: ${comment}`;
    const check = async () => {
      const signature = toLowS(derToRaw(fromHex(sig)));
      // The contract refuses the larger of the two values of `s`.
      if (result === "valid") assert.ok(BigInt(`0x${toHex(signature.subarray(32))}`) <= order / 2n, label);
      return isValidProof({ publicKey: fromHex(point), message: fromHex(msg), signature });
    };
    const passed = await check().catch((error: Error) => {
      if (error instanceof assert.AssertionError || !/Malformed DER/.test(error.message)) throw error;
      return false;
    });
    assert.equal(passed, result === "valid", label);
  }
});

/** The claim that npm signed on 2026-12-27, as it lists it: two signatures by the same key. */
const CLAIM = {
  name: "bumptip-claim-version",
  version: "0.0.0-stellar.1.GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR",
  integrity: "sha512-RoDU6J7dHfJLw2+1Q++3fxD4iE3W2Fc6ZptD9+ZqojNawpVlOjQZkjzYatu7YAql2N2AsQaIcPaWl3CynWHZJw==",
  tarball: "",
  publishedAt: "2026-12-27T12:22:24.851Z",
  signatures: [
    "MEQCIB3SPOpfSj/u9BBArUB0/9K7XC3SlLoVy8KP4iOvE1iGAiBzzRaqgr/Eg0eoGCqqAjZmt903T8qCC4IWiTwNixGs6w==",
    "MEQCIEia0pwGCp6b7WB4IU9TahZso1XVdIr9ftose63t05xiAiABcNk9BfAFaHRPVxFOtD2P3ZX5gFW7MM7AePk0ArJqHw==",
  ].map((sig) => ({ keyid: KEY.keyid, sig })),
};

test("proves the claim npm signed twice, whichever of its signatures is damaged", async () => {
  const [first, second] = CLAIM.signatures as [{ keyid: string; sig: string }, { keyid: string; sig: string }];
  const contractKey = fromHex(EXPECTED.publicKey);
  const other = { ...first, sig: EXPRESS.signatures[0]!.sig };
  const malformed = { ...first, sig: "AAAA" };
  for (const [signatures, valid] of [
    [[first, second], first],
    [[other, second], second],
    [[malformed, second], second],
    [[first, other], first],
  ] as const) {
    const published = { ...CLAIM, signatures: [...signatures] };
    const { signature } = await proveVersion(published, [KEY]);
    assert.equal(toHex(signature), toHex(toLowS(derToRaw(fromBase64(valid.sig)))));
    assert.equal(await isSignedWith(published, contractKey), true);
  }
  const forged = { ...CLAIM, signatures: [other, malformed] };
  await assert.rejects(proveVersion(forged, [KEY]));
  assert.equal(await isSignedWith(forged, contractKey), false);
});
