import { TransactionBuilder, type Keypair } from "@stellar/stellar-sdk/base";
import { NETWORK } from "./deployments.ts";

/** Signs transactions: a secret key, the stellar CLI or a browser wallet. */
export interface Signer {
  address: string;
  /** Takes and returns a transaction envelope in base64 XDR. */
  sign(transaction: string): Promise<string>;
  /**
   * Called once the transaction is signed and before it is sent, so that it
   * can be found again whatever happens next. Throwing stops it: nothing is sent.
   */
  beforeSend?(transaction: SignedTransaction): void;
}

/** What is needed to look for a transaction later: see `Escrow.findOutcome`. */
export interface SignedTransaction {
  hash: string;
  /** Unix time in seconds after which the network no longer takes it. */
  validUntil: number;
}

/** Signs with a key held in memory. */
export function keypairSigner(keypair: Keypair): Signer {
  return {
    address: keypair.publicKey(),
    async sign(envelope) {
      const transaction = TransactionBuilder.fromXDR(envelope, NETWORK.passphrase);
      transaction.sign(keypair);
      return transaction.toXDR();
    },
  };
}
