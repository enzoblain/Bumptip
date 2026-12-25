import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidProof, signedMessage } from "../../cli/src/core/signature.ts";
import { fromHex, utf8 } from "../../cli/src/core/bytes.ts";
import { TEST_DEPLOYMENT } from "../../cli/src/core/deployments.ts";
import { isPackageName } from "../../cli/src/core/package-spec.ts";
import { failsWith, formatTable, newPackageName, publishTestClaim } from "./claims.ts";

const ADDRESS = "GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR";

test("uses a new valid package name each time", () => {
  assert.ok(isPackageName(newPackageName("paid")));
  assert.notEqual(newPackageName("paid"), newPackageName("paid"));
});

test("signs a claim with the key the test contract trusts, for this package only", async () => {
  const proof = await publishTestClaim("some-package", { sequence: 1, address: ADDRESS });
  assert.equal(proof.version, `0.0.0-stellar.1.${ADDRESS}`);
  const isValidFor = (name: string) =>
    isValidProof({
      publicKey: fromHex(TEST_DEPLOYMENT.registryPublicKey),
      message: utf8(signedMessage(name, proof.version, proof.integrity)),
      signature: proof.signature,
    });
  assert.equal(await isValidFor("some-package"), true);
  assert.equal(await isValidFor("another-package"), false);
});

test("only takes the expected refusal for a success", () => {
  const failure = "HostError: Error(Contract, #8808)\n log: Error(Crypto, InvalidInput)";
  assert.equal(failsWith(failure, "Contract, #8808"), true);
  assert.equal(failsWith(failure, "Crypto, InvalidInput"), false);
  assert.equal(failsWith(null, "Contract, #8808"), false);
});

test("aligns the table", () => {
  assert.equal(formatTable([["a", "bb", "c"], ["aaa", "b", "c"]]), "a    bb  c\naaa  b   c");
});
