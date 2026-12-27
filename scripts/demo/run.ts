/**
 * Runs the whole life of a payment on Stellar testnet: fund, claim, public
 * delay, release, and three claims the contract refuses.
 *
 * Usage: npm run demo
 *
 * Needs only Node. Creates its own throwaway accounts. Exits with 1 as soon as
 * something does not happen as expected. See docs/testnet.md.
 */
import { Contract, Keypair, nativeToScVal } from "@stellar/stellar-sdk/base";
import { toHex } from "../../cli/src/core/bytes.ts";
import type { ClaimProof } from "../../cli/src/core/contract-values.ts";
import {
  NPM_DEPLOYMENT,
  SIGNATURE_CHECK,
  TEST_DEPLOYMENT,
  transactionUrl,
  XLM,
} from "../../cli/src/core/deployments.ts";
import { Escrow } from "../../cli/src/core/escrow.ts";
import { formatAmount, formatDuration } from "../../cli/src/core/format.ts";
import { createAccount } from "../../cli/src/core/friendbot.ts";
import {
  fetchPackage,
  fetchRegistryKeys,
  fetchTarballIntegrity,
  NPM_REGISTRY,
  readVersion,
} from "../../cli/src/core/registry.ts";
import { retry } from "../../cli/src/core/retry.ts";
import { proveVersion } from "../../cli/src/core/signature.ts";
import type { Signer } from "../../cli/src/core/signer.ts";
import type { Receipt, Resources } from "../../cli/src/core/transactions.ts";
import { UserError } from "../../cli/src/core/user-error.ts";
import { Testnet } from "../testnet/client.ts";
import { DELAYS, sendOnce, waitForLedger } from "../testnet/follow.ts";
import { runScript } from "../testnet/script.ts";
import { claimOperation, failsWith, formatTable, newPackageName, publishTestClaim } from "./claims.ts";

const PAID = 50_000_000n;
const REAL_PACKAGE = { name: "express", version: "5.3.0" };
const BAD_SIGNATURE = "Crypto, InvalidInput";
const STALE_CLAIM = "Contract, #8808";

const started = Date.now();
const links: { step: string; result: string; hash: string }[] = [];

function say(line: string): void {
  console.log(`[${formatDuration(Math.floor((Date.now() - started) / 1000)).padStart(10)}] ${line}`);
}

function record(step: string, result: string, hash: string): void {
  links.push({ step, result, hash });
  say(`  ${result}: ${transactionUrl(hash)}`);
}

function expect(condition: boolean, expectation: string): void {
  if (!condition) throw new UserError(`Expected, but not observed: ${expectation}`);
}

/** REAL npm data: the registry's signature on a public package, off chain then in a contract. */
async function checkRealSignature(
  testnet: Testnet,
  npmEscrow: Escrow,
  courier: Signer,
  sent: string[],
): Promise<void> {
  const label = `${REAL_PACKAGE.name}@${REAL_PACKAGE.version}`;
  say(`REAL npm signature: ${label}, from ${NPM_REGISTRY.url}`);
  const [found, keys, trusted] = await Promise.all([
    retry(() => fetchPackage(NPM_REGISTRY, REAL_PACKAGE.name)),
    retry(() => fetchRegistryKeys(NPM_REGISTRY)),
    retry(() => npmEscrow.npmKey()),
  ]);
  const published = found && readVersion(found, REAL_PACKAGE.version);
  if (!published) throw new UserError(`npm does not list ${label}.`);
  const proof = await proveVersion(published, keys);
  say("  off chain: npm's key signed this name, version and integrity");
  const integrity = await retry(() => fetchTarballIntegrity(NPM_REGISTRY, published));
  expect(integrity === published.integrity, "npm serves the file it signed");
  expect(toHex(trusted) === toHex(proof.publicKey), "the npm escrow contract trusts the key that signed");
  say("  the file matches, and the escrow for real npm claims trusts this very key");

  const call = new Contract(SIGNATURE_CHECK.contractId).call(
    "verify_npm_signature",
    ...[proof.publicKey, proof.message, proof.signature].map((bytes) => nativeToScVal(bytes)),
  );
  const prepared = await testnet.simulate(courier.address, call);
  if (prepared.error !== null) throw new UserError(`A contract refused npm's signature on ${label}.`);
  const { hash, passed } = await testnet.submit(courier, prepared.transaction);
  sent.push(hash);
  expect(passed, "a contract accepts npm's real signature");
  record("Check npm's real signature", "Accepted", hash);
}

/** What every step of the demo uses. */
interface Demo {
  testnet: Testnet;
  escrow: Escrow;
  payer: Signer;
  /** Submits transactions, and could be anyone. */
  courier: Signer;
  /** Only an address: the author needs no account and signs nothing. */
  author: string;
  /** The hash of each transaction sent so far. */
  sent: string[];
}

async function createAccounts(escrow: Escrow): Promise<Pick<Demo, "payer" | "courier" | "author">> {
  say("Creating two throwaway accounts, funded with play money by friendbot");
  const accountExists = (address: string) => escrow.accountExists(address);
  const [payer, courier] = await Promise.all([createAccount(accountExists), createAccount(accountExists)]);
  const author = Keypair.random().publicKey();
  say(`  payer   ${payer.address}`);
  say(`  courier ${courier.address}, who submits transactions and could be anyone`);
  say(`  author  ${author}, which does not exist on testnet yet`);
  return { payer, courier, author };
}

/** Sends a call that must pass, and returns its hash. */
async function send({ escrow, sent }: Demo, call: () => Promise<Receipt<unknown>>): Promise<string> {
  const hash = await sendOnce(escrow, call);
  sent.push(hash);
  return hash;
}

const readBalance = ({ escrow }: Demo, name: string) => retry(() => escrow.balance(name, XLM.contractId));
const readClaim = ({ escrow }: Demo, name: string) => retry(() => escrow.getClaim(name));

/** Sets the same amount aside for each package, in one transaction. */
async function payPackages(demo: Demo, names: [string, string]): Promise<void> {
  say(`Paying ${formatAmount(PAID, XLM)} to each of ${names.join(" and ")}`);
  const payments = names.map((name) => ({ package: name, amount: PAID }));
  const funded = await send(demo, () => demo.escrow.fund(demo.payer, XLM.contractId, payments));
  for (const name of names) {
    expect((await readBalance(demo, name)) === PAID, "both packages hold the money");
  }
  record("Pay two packages", "Accepted", funded);
}

/** Sends a claim that must fail, for a known reason, and leaves a failed transaction to look at. */
async function refuse(
  { testnet, courier, sent }: Demo,
  { step, proof, reason, resources }: { step: string; proof: ClaimProof; reason: string; resources: Resources },
): Promise<void> {
  say(step);
  const operation = claimOperation(proof);
  const { error } = await testnet.simulate(courier.address, operation);
  expect(failsWith(error, reason), `${step}: refused with Error(${reason})`);
  const outcome = await testnet.submit(courier, await testnet.build(courier.address, operation, resources));
  sent.push(outcome.hash);
  expect(!outcome.passed && outcome.trapped, `${step}: stopped by the contract`);
  // Some servers keep no log: the simulation above then gives the reason alone.
  expect(outcome.reason === null || outcome.reason === reason, `${step}: recorded with Error(${reason})`);
  record(step, `Refused: ${reason}`, outcome.hash);
}

/**
 * Claims `paid` for the author, among three claims that the contract refuses.
 *
 * @param target - another package that holds money, which the claim must not reach.
 * @returns when the money can be sent, in Unix seconds.
 */
async function claimForAuthor(demo: Demo, paid: string, target: string): Promise<number> {
  const { testnet, escrow, courier, author } = demo;
  const claim = await publishTestClaim(paid, { sequence: 1, address: author });
  // Taken while the genuine claim is valid: a refused call cannot tell which resources it needs.
  const rehearsal = await testnet.simulate(courier.address, claimOperation(claim));
  if (rehearsal.error !== null) throw new UserError("The contract refused a genuine claim.");
  const { resources } = rehearsal;

  const thief = Keypair.random().publicKey();
  const altered = { ...claim, version: claim.version.replace(author, thief) };
  await refuse(demo, { step: "Refusal 1: address replaced", proof: altered, reason: BAD_SIGNATURE, resources });
  const moved = { ...claim, package: target };
  await refuse(demo, { step: "Refusal 2: another package's name", proof: moved, reason: BAD_SIGNATURE, resources });
  expect((await readClaim(demo, paid)) === null, "nobody has claimed yet");

  say("The author's claim, submitted by the courier");
  const claimed = await send(demo, () => escrow.claim(courier, claim));
  const standing = await readClaim(demo, paid);
  if (standing?.payout !== author) throw new UserError("The claim does not pay the author.");
  record("Claim one of them", "Accepted", claimed);

  await refuse(demo, { step: "Refusal 3: same number replayed", proof: claim, reason: STALE_CLAIM, resources });
  expect((await readClaim(demo, paid))?.releaseAt === standing.releaseAt, "the claim is unchanged");
  return standing.releaseAt;
}

/** Waits for the end of the delay, then sends the money of `paid` to the author. */
async function releaseToAuthor(demo: Demo, paid: string, releaseAt: number): Promise<void> {
  const { escrow, courier, author } = demo;
  say(`Waiting for the public delay, ${formatDuration(TEST_DEPLOYMENT.claimDelay)} on the test contract`);
  await waitForLedger(escrow, releaseAt);
  const released = await send(demo, () => escrow.release(courier, paid, XLM.contractId));
  const received = await retry(() => escrow.tokenBalance(author, XLM.contractId));
  expect(received === PAID && (await readBalance(demo, paid)) === 0n, "the author received everything");
  record(`Send ${formatAmount(PAID, XLM)} to its author`, "Accepted", released);
}

function printSummary(): void {
  console.log("\nEverything happened as expected. Every transaction can be opened, refused ones included:\n");
  console.log(formatTable(links.map(({ step, result, hash }) => [step, result, transactionUrl(hash)])));
  console.log(`
The explorer shows a refused transaction as "Failed", without the reason. It is in the Stellar server's log:
  ${BAD_SIGNATURE}: the signature does not cover this package name and this address
  ${STALE_CLAIM}: a claim with this number or a larger one exists (StaleClaim)

Real:       npm's signature on ${REAL_PACKAGE.name}@${REAL_PACKAGE.version}, the first transaction; the network and every transaction.
Test data:  the two packages and their claim, signed with a FAKE key that anyone can use, on a separate contract.
Not shown:  a real claim. npm signed one, for our own package, and the contract accepted it: see docs/npm-spike.md.
Done in ${formatDuration(Math.round((Date.now() - started) / 1000))}.`);
}

await runScript(async (rpcUrl, sent) => {
  const testnet = new Testnet(rpcUrl);
  const escrow = new Escrow(TEST_DEPLOYMENT.contractId, rpcUrl, DELAYS);
  const demo: Demo = { testnet, escrow, sent, ...(await createAccounts(escrow)) };
  await checkRealSignature(testnet, new Escrow(NPM_DEPLOYMENT.contractId, rpcUrl), demo.courier, sent);

  say("TEST DATA from here on: only npm can sign real claims, so a FAKE registry key signs these");
  const paid = newPackageName("paid");
  const target = newPackageName("target");
  await payPackages(demo, [paid, target]);
  await releaseToAuthor(demo, paid, await claimForAuthor(demo, paid, target));
  expect((await readBalance(demo, target)) === PAID, "the other package kept its money");
  expect((await readClaim(demo, target)) === null, "nobody claimed the other package");
  printSummary();
});
