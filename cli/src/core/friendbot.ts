import { Keypair } from "@stellar/stellar-sdk/base";
import { ANSWER_TIMEOUT } from "./connection.ts";
import { friendbotUrl } from "./deployments.ts";
import { retry } from "./retry.ts";
import { keypairSigner, type Signer } from "./signer.ts";
import { ConnectionError } from "./user-error.ts";

/** How long to insist, in milliseconds. */
interface Patience {
  /** Waits between two attempts. */
  delays?: readonly number[];
  /** The longest that friendbot can take to answer. */
  timeout?: number;
}

/**
 * Creates a testnet account with friendbot's play money. Its key only exists
 * in memory: it is never written or printed.
 *
 * @param accountExists - asks a Stellar server, as `Escrow.accountExists` does.
 * @throws ConnectionError if the account is still missing after the last attempt.
 */
export async function createAccount(
  accountExists: (address: string) => Promise<boolean>,
  { delays = [2000, 5000, 10_000, 20_000], timeout = ANSWER_TIMEOUT }: Patience = {},
): Promise<Signer> {
  const signer = keypairSigner(Keypair.random());
  let funded = false;
  await retry(async () => {
    funded ||= await fetch(friendbotUrl(signer.address), { signal: AbortSignal.timeout(timeout) }).then(
      ({ ok }) => ok,
      () => false,
    );
    // Asked in every case: friendbot refuses an account it already funded, whose
    // answer may have been lost, and the Stellar server can be a ledger late.
    if (!(await accountExists(signer.address))) {
      throw new ConnectionError(
        funded
          ? "Friendbot funded an account that the Stellar server does not show. Try again in a minute."
          : "Friendbot, the service that hands out testnet money, did not fund the account. Try again in a minute.",
      );
    }
  }, delays);
  return signer;
}
