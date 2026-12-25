import {
  type SorobanDataBuilder,
  TransactionBuilder,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk/base";
import { Api, assembleTransaction, Server } from "@stellar/stellar-sdk/rpc";
import { toHex } from "../../cli/src/core/bytes.ts";
import { NETWORK } from "../../cli/src/core/deployments.ts";
import type { Signer } from "../../cli/src/core/escrow.ts";
import { readAccount, readLedgerTime, wasTurnedAway } from "../../cli/src/core/ledger.ts";
import { retry } from "../../cli/src/core/retry.ts";
import { ConnectionError, UserError } from "../../cli/src/core/user-error.ts";
import { unknownResult } from "./follow.ts";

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
    this.server = new Server(rpcUrl, { allowHttp: new URL(rpcUrl).protocol === "http:" });
    this.#delays = delays;
  }

  /** @throws UserError if the server belongs to another network, where nothing of the project exists. */
  async requireTestnet(): Promise<void> {
    const { passphrase } = await this.read(() => this.server.getNetwork());
    if (passphrase === NETWORK.passphrase) return;
    throw new UserError(
      "The server is not a testnet one: unset STELLAR_RPC_URL or give a testnet address.",
    );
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
    const account = await this.read(() => readAccount(this.server, address));
    if (!account) throw new UserError(`The account ${address} does not exist on testnet.`);
    // This computer's clock may be wrong, and the network would refuse the transaction.
    const now = await this.read(() => readLedgerTime(this.server));
    const builder = new TransactionBuilder(account, {
      fee: INCLUSION_FEE,
      networkPassphrase: NETWORK.passphrase,
    })
      .addOperation(operation)
      .setTimebounds(0, now + VALIDITY);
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
    // Once an answer was lost, the transaction may have passed: any later
    // refusal can come from that, and only its result tells.
    let maybeSent = false;
    try {
      await retry(async () => {
        let status: Api.SendTransactionStatus | "429";
        try {
          ({ status } = await this.server.sendTransaction(signed));
        } catch (error) {
          if (!wasTurnedAway(error)) {
            maybeSent = true;
            throw new ConnectionError("No answer");
          }
          status = "429";
        }
        if (status === "429" || status === "TRY_AGAIN_LATER") {
          throw new ConnectionError(
            `Testnet is too busy and did not take transaction ${hash}: it changed nothing. Try again in a minute.`,
          );
        }
        if (status === "ERROR") {
          throw new UserError(`Testnet refused transaction ${hash} before running it: nothing changed.`);
        }
      }, this.#delays);
    } catch (error) {
      if (!maybeSent) throw error;
    }

    let result;
    try {
      result = await this.read(() => this.server.pollTransaction(hash, { attempts: VALIDITY + 10 }));
    } catch {
      throw unknownResult(hash);
    }
    if (result.status === Api.GetTransactionStatus.NOT_FOUND) throw unknownResult(hash);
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
