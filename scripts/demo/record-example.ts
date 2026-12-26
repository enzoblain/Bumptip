/**
 * Runs the claim that the web app shows as an example, and writes its
 * transactions to contracts/recorded-claim.json: servers forget events after a
 * few days.
 *
 * Usage: npm run record-example
 *
 * To run once per test contract. Anyone can replace the claim later with the
 * public fake key: the file tells what happened, not what the contract holds.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk/base";
import { TEST_DEPLOYMENT, TOKENS, XLM } from "../../cli/src/core/deployments.ts";
import { Escrow } from "../../cli/src/core/escrow.ts";
import { createAccount } from "../../cli/src/core/friendbot.ts";
import { retry } from "../../cli/src/core/retry.ts";
import { DELAYS, sendOnce, waitForLedger } from "../testnet/follow.ts";
import { runScript } from "../testnet/script.ts";
import { publishTestClaim } from "./claims.ts";

const NAME = "bumptip-recorded-claim";
const FILE = join(import.meta.dirname, "../../contracts/recorded-claim.json");

await runScript(async (rpcUrl, sent) => {
  const escrow = new Escrow(TEST_DEPLOYMENT.contractId, rpcUrl, DELAYS);
  if (await retry(() => escrow.getClaim(NAME))) {
    throw new Error(`${NAME} is already claimed on this contract: the example starts from an unclaimed package`);
  }
  const signer = await createAccount((address) => escrow.accountExists(address));
  const payout = Keypair.random().publicKey();
  const proof = await publishTestClaim(NAME, { sequence: 1, address: payout });
  sent.push(await sendOnce(escrow, () => escrow.fund(signer, XLM.contractId, [{ package: NAME, amount: 50_000_000n }])));
  sent.push(await sendOnce(escrow, () => escrow.claim(signer, proof)));
  const claim = (await retry(() => escrow.getClaim(NAME)))!;
  await waitForLedger(escrow, claim.releaseAt);
  sent.push(await sendOnce(escrow, () => escrow.release(signer, NAME, XLM.contractId)));

  const { events } = await retry(() => escrow.history(NAME));
  if (events.map(({ type }) => type).join() !== "released,claimed,funded") {
    throw new Error("The server does not list the three events of the example");
  }
  const recorded = {
    description:
      "TEST DATA. A complete claim on the test contract, signed with the FAKE registry key and recorded by scripts/demo/record-example.ts. The web app shows it as a record of what happened, whatever claim stands now. Amounts are in the smallest unit of the token named by `symbol`, times in Unix seconds.",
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
});
