import {
  type Account,
  type SorobanDataBuilder,
  TransactionBuilder,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk/base";
import { Api, assembleTransaction, Server } from "@stellar/stellar-sdk/rpc";
import { toHex } from "../../cli/src/core/bytes.ts";
import { NETWORK, transactionUrl } from "../../cli/src/core/deployments.ts";
import type { Signer } from "../../cli/src/core/escrow.ts";
import { retry } from "../../cli/src/core/retry.ts";
import { ConnectionError, UserError } from "../../cli/src/core/user-error.ts";

/** In stroops, added to the fee for the resources used. */
const INCLUSION_FEE = "100000";
/** In seconds. */
const VALIDITY = 120;

/** The resources and the fee a transaction declares. */
export type Resources = ReturnType<SorobanDataBuilder["build"]>;

/** How a transaction ended. */
export interface Outcome {
  hash: string;
  passed: boolean;
  /** Whether the contract stopped it, rather than a lack of fee or resources. */
  trapped: boolean;
  /** The error the network recorded, such as `Contract, #8808`. Null when the server does not tell. */
  reason: string | null;
}

/**
 * Sends testnet transactions that `Escrow` does not: the ones expected to
 * fail, which it never sends, and those that are not calls to the escrow.
 */
export class Testnet {
  readonly server: Server;
  readonly #delays: readonly number[];

  /** @param delays - waits between two attempts, in milliseconds. */
  constructor(rpcUrl: string, delays: readonly number[] = [1000, 2000, 4000, 8000, 16000]) {
    this.server = new Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http:") });
    this.#delays = delays;
  }

  /** Asks the server again when it does not answer. Never use it to send. */
  read<T>(request: () => Promise<T>): Promise<T> {
    return retry(async () => {
      try {
        return await request();
      } catch {
        // The server's address may hold an access key, so its own message is left out.
        throw new ConnectionError("The Stellar testnet server does not answer. Try again in a minute.");
      }
    }, this.#delays);
  }

  /** Runs an operation without sending it. */
  async simulate(
    address: string,
    operation: xdr.Operation,
    resources?: Resources,
  ): Promise<{ error: string } | { error: null; transaction: Transaction; resources: Resources }> {
    const draft = await this.build(address, operation, resources);
    const simulation = await this.read(() => this.server.simulateTransaction(draft));
    if (Api.isSimulationError(simulation)) return { error: simulation.error };
    return {
      error: null,
      transaction: assembleTransaction(draft, simulation).build(),
      resources: simulation.transactionData.build(),
    };
  }

  /** Builds a transaction that declares `resources`, without checking what it does. */
  async build(address: string, operation: xdr.Operation, resources?: Resources): Promise<Transaction> {
    const account: Account = await this.read(() => this.server.getAccount(address));
    const builder = new TransactionBuilder(account, {
      fee: INCLUSION_FEE,
      networkPassphrase: NETWORK.passphrase,
    })
      .addOperation(operation)
      .setTimeout(VALIDITY);
    if (resources) builder.setSorobanData(resources);
    return builder.build();
  }

  /**
   * Signs and sends a transaction, then waits for its result. When no answer
   * comes, sends the very same one again: the network applies it once at most.
   */
  async submit(signer: Signer, transaction: Transaction): Promise<Outcome> {
    const signed = TransactionBuilder.fromXDR(await signer.sign(transaction.toXDR()), NETWORK.passphrase);
    const hash = toHex(signed.hash());
    // After a lost answer, a refusal can mean that the first attempt passed.
    let maybeSent = false;
    await retry(async () => {
      let status: Api.SendTransactionStatus;
      try {
        ({ status } = await this.server.sendTransaction(signed));
      } catch {
        maybeSent = true;
        throw new ConnectionError(`No answer came about transaction ${hash}. Look at ${transactionUrl(hash)}`);
      }
      if (status === "TRY_AGAIN_LATER") {
        throw new ConnectionError("Testnet is too busy to take the transaction. Try again in a minute.");
      }
      if (status === "ERROR" && !maybeSent) {
        throw new UserError(`Testnet refused transaction ${hash} before running it.`);
      }
    }, this.#delays);

    const result = await this.read(() => this.server.pollTransaction(hash, { attempts: VALIDITY + 10 }));
    if (result.status === Api.GetTransactionStatus.NOT_FOUND) {
      throw new UserError(`Transaction ${hash} has no result. Look at ${transactionUrl(hash)}`);
    }
    return {
      hash,
      passed: result.status === Api.GetTransactionStatus.SUCCESS,
      trapped: JSON.stringify(result.resultXdr).includes('"trapped"'),
      reason: readReason(JSON.stringify(result.diagnosticEventsXdr ?? [])),
    };
  }
}

/** Finds the first error of a transaction's log, and writes it as simulations do. */
export function readReason(log: string): string | null {
  const [, type, detail] = /"error":\{"(\w+)":"?(\w+)"?\}/.exec(log) ?? [];
  if (!type || !detail) return null;
  const pascal = (name: string) => name.replace(/(?:^|_)(\w)/g, (_, letter: string) => letter.toUpperCase());
  return `${pascal(type)}, ${/^\d+$/.test(detail) ? `#${detail}` : pascal(detail)}`;
}
