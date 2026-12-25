/**
 * Runs the claim that the web app shows as an example, and writes its
 * transactions to contracts/recorded-claim.json: servers forget events after a
 * few days.
 *
 * Usage: npm run record-example
 *
 * To run once per test contract. The claim has the largest number the contract
 * accepts, so nobody can replace it with the public fake key.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk/base";
import { TEST_DEPLOYMENT, TOKENS } from "../../cli/src/core/deployments.ts";
import { Escrow } from "../../cli/src/core/escrow.ts";
import { retry } from "../../cli/src/core/retry.ts";
import { readRpcUrl } from "../../cli/src/rpc-url.ts";
import { createAccount } from "../testnet/accounts.ts";
import { sendOnce, waitForLedger } from "../testnet/follow.ts";
import { publishTestClaim } from "./claims.ts";

const NAME = "bumptip-recorded-claim";
const FILE = join(import.meta.dirname, "../../contracts/recorded-claim.json");
const XLM = TOKENS.find(({ symbol }) => symbol === "XLM")!.contractId;

const escrow = new Escrow(TEST_DEPLOYMENT.contractId, readRpcUrl(process.env));

async function main(): Promise<void> {
  if (await retry(() => escrow.getClaim(NAME))) {
    throw new Error(`${NAME} is already claimed on this contract, for good`);
  }
  const signer = await createAccount(escrow);
  const payout = Keypair.random().publicKey();
  const proof = await publishTestClaim(NAME, { sequence: Number.MAX_SAFE_INTEGER, address: payout });
  await sendOnce(escrow, () => escrow.fund(signer, XLM, [{ package: NAME, amount: 50_000_000n }]));
  await sendOnce(escrow, () => escrow.claim(signer, proof));
  const claim = (await retry(() => escrow.getClaim(NAME)))!;
  await waitForLedger(escrow, claim.releaseAt);
  await sendOnce(escrow, () => escrow.release(signer, NAME, XLM));

  const { events } = await retry(() => escrow.history(NAME));
  if (events.map(({ type }) => type).join() !== "released,claimed,funded") {
    throw new Error("The server does not list the three events of the example");
  }
  const recorded = {
    description:
      "TEST DATA. A complete claim on the test contract, signed with the FAKE registry key and recorded by scripts/demo/record-example.ts. The web app shows these transactions once Stellar servers have forgotten their events. Amounts are in the smallest unit of the token named by `symbol`, times in Unix seconds.",
    contractId: TEST_DEPLOYMENT.contractId,
    package: NAME,
    recordedAt: await retry(() => escrow.ledgerTime()),
    claim,
    // Named by its symbol: secret scans take the address of a "token" for a key.
    events: events.map((event) => {
      if (!("token" in event)) return event;
      const { token, ...rest } = event;
      return { ...rest, symbol: TOKENS.find(({ contractId }) => contractId === token)!.symbol };
    }),
  };
  const text = JSON.stringify(recorded, (_, value) => (typeof value === "bigint" ? String(value) : value), 2);
  writeFileSync(FILE, `${text}\n`);
  console.log(`Wrote ${FILE}`);
}

try {
  await main();
} catch (error) {
  console.error(`Error: ${(error as Error).message}`);
  process.exitCode = 1;
}
