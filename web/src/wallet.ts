import varial from "@stellar/varial-sdk";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk/base";
import { NETWORK } from "../../cli/src/core/deployments.ts";
import type { Signer } from "../../cli/src/core/escrow.ts";
import { ConnectionError, UserError } from "../../cli/src/core/user-error.ts";

const FRIENDBOT = "https://friendbot.stellar.org";
/** Varial's code for a request the person declined. */
const DECLINED = -4;

/** An account that can sign in this page. */
export interface Wallet extends Signer {
  kind: "varial" | "throwaway";
}

/** The part of Varial that is used; tests replace it. */
export type Varial = Pick<
  typeof varial,
  "isConnected" | "requestAccess" | "getNetworkDetails" | "signTransaction"
>;

/** Asks the Varial extension, formerly Freighter, for an account, on testnet only. */
export async function connectVarial(extension: Varial = varial): Promise<Wallet> {
  const { isConnected } = await extension.isConnected();
  if (!isConnected) {
    throw new UserError(
      "Varial (formerly Freighter) did not answer. Install it from varialwallet.com and reload this page, or use a throwaway account.",
    );
  }
  const access = await extension.requestAccess();
  if (access.error || !access.address) {
    throw new UserError("Varial did not share an account. Unlock it and connect again.");
  }
  await requireTestnet(extension);
  const { address } = access;
  return {
    kind: "varial",
    address,
    async sign(transaction) {
      // The network can be changed in the extension at any time.
      await requireTestnet(extension);
      const signed = await extension.signTransaction(transaction, {
        networkPassphrase: NETWORK.passphrase,
        address,
      });
      if (signed.error) {
        throw new UserError(
          signed.error.code === DECLINED
            ? "The signature was declined in Varial. Nothing was sent and no money moved."
            : "Varial could not sign. Nothing was sent: check that it is unlocked, then try again.",
        );
      }
      if (signed.signerAddress && signed.signerAddress !== address) {
        throw new UserError(
          "Varial signed with another account. Nothing was sent: disconnect, then connect the account you want.",
        );
      }
      return signed.signedTxXdr;
    },
  };
}

/**
 * Creates a testnet account whose key only exists in the memory of this page,
 * and has friendbot fund it with play money.
 */
export async function createThrowaway(
  request: (url: string) => Promise<Response> = (url) => fetch(url),
): Promise<Wallet> {
  const keypair = Keypair.random();
  const address = keypair.publicKey();
  let funded: boolean;
  try {
    funded = (await request(`${FRIENDBOT}/?addr=${address}`)).ok;
  } catch {
    funded = false;
  }
  if (!funded) {
    throw new ConnectionError(
      "Friendbot, the service that hands out testnet money, did not fund the account. Try again in a minute.",
    );
  }
  return {
    kind: "throwaway",
    address,
    async sign(envelope) {
      const transaction = TransactionBuilder.fromXDR(envelope, NETWORK.passphrase);
      transaction.sign(keypair);
      return transaction.toXDR();
    },
  };
}

async function requireTestnet(extension: Varial): Promise<void> {
  const { networkPassphrase, error } = await extension.getNetworkDetails();
  if (error || networkPassphrase !== NETWORK.passphrase) {
    throw new UserError(
      "Varial is not on testnet, the only network Bumptip uses. Choose the testnet in Varial, then try again.",
    );
  }
}
