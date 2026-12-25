/**
 * Fetches a published version from the npm registry and checks its signature.
 *
 * Usage: npm run spike:check [-- <name>@<version>]
 *
 * Without argument, checks the test package. Exits with 0 when every check
 * passes, 1 when one fails, 2 when the version is not published.
 */
import { formatClaimVersion, parseClaimVersion } from "./claim-version.ts";
import {
  fetchRegistryKeys,
  fetchTarballIntegrity,
  fetchVersion,
  isValidProof,
  proveVersion,
  signedMessage,
} from "./registry.ts";
import { TEST_PACKAGE } from "./test-package.ts";

const spec = process.argv[2] ?? `${TEST_PACKAGE.name}@${formatClaimVersion(TEST_PACKAGE)}`;
const separator = spec.lastIndexOf("@");
if (separator < 1) throw new Error(`Expected <name>@<version>, got ${spec}`);
const name = spec.slice(0, separator);
const version = spec.slice(separator + 1);

const published = await fetchVersion(name, version);
if (!published) {
  console.log(`PENDING: ${spec} is not on the npm registry.`);
  process.exit(2);
}
if (published.name !== name || published.version !== version) {
  throw new Error(`The registry returned ${published.name}@${published.version} for ${spec}`);
}

const proof = proveVersion(published, await fetchRegistryKeys());
console.log(`ok: npm signed ${proof.message}`);

if ((await fetchTarballIntegrity(published.tarball)) !== published.integrity) {
  throw new Error("The tarball does not match the signed integrity");
}
console.log("ok: the tarball matches the signed integrity");

const claim = parseClaimVersion(version);
if (claim) {
  console.log(`ok: claim ${claim.sequence} pays ${claim.address}`);
  const lastLetter = version.endsWith("A") ? "B" : "A";
  const altered = signedMessage(name, version.slice(0, -1) + lastLetter, published.integrity);
  if (isValidProof({ ...proof, message: Buffer.from(altered) })) {
    throw new Error("The signature also accepts an altered address");
  }
  console.log("ok: the signature refuses an altered address");
} else {
  console.log("note: this version is not a claim, so it holds no Stellar address");
}

console.log(`
published at: ${published.publishedAt}
dist-tags: ${JSON.stringify(published.distTags)}

Arguments for the spike contract's verify_npm_signature:
  --public_key ${proof.publicKey.toString("hex")}
  --message ${proof.message.toString("hex")}
  --signature ${proof.signature.toString("hex")}`);
