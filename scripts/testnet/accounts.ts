import { Keypair } from "@stellar/stellar-sdk/base";
import { friendbotUrl } from "../../cli/src/core/deployments.ts";
import type { Escrow } from "../../cli/src/core/escrow.ts";
import { retry } from "../../cli/src/core/retry.ts";
import { keypairSigner, type Signer } from "../../cli/src/core/signer.ts";
import { ConnectionError } from "../../cli/src/core/user-error.ts";

const TIMEOUT = 30_000;

/**
 * Creates a testnet account with friendbot's play money. Its key only exists
 * in memory: it is never written or printed.
 *
 * @param delays - waits between two attempts, in milliseconds.
 */
export async function createAccount(
  escrow: Pick<Escrow, "accountExists">,
  request: (url: string) => Promise<Response> = (url) =>
    fetch(url, { signal: AbortSignal.timeout(TIMEOUT) }),
  delays: readonly number[] = [2000, 5000, 10_000, 20_000],
): Promise<Signer> {
  const signer = keypairSigner(Keypair.random());
  let funded = false;
  await retry(async () => {
    funded ||= await request(friendbotUrl(signer.address)).then(
      ({ ok }) => ok,
      () => false,
    );
    // Asked in every case: friendbot refuses an account it already funded, whose
    // answer may have been lost, and the Stellar server can be a ledger late.
    if (!(await escrow.accountExists(signer.address))) {
      throw new ConnectionError(
        funded
          ? "Friendbot funded an account that the Stellar server does not show. Try again in a minute."
          : "Friendbot, the service that hands out testnet money, did not fund an account. Try again in a minute.",
      );
    }
  }, delays);
  return signer;
}
