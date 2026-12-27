import type { Transaction, xdr } from "@stellar/stellar-sdk/base";
import { Api, assembleTransaction, type Server } from "@stellar/stellar-sdk/rpc";
import { Connection } from "../../cli/src/core/connection.ts";
import { readAccount, readLedgerTime } from "../../cli/src/core/ledger.ts";
import { retry } from "../../cli/src/core/retry.ts";
import type { Signer } from "../../cli/src/core/signer.ts";
import { buildTransaction, handOver, signTransaction, type Resources } from "../../cli/src/core/transactions.ts";
import { ConnectionError, UserError } from "../../cli/src/core/user-error.ts";
import { DELAYS, unknownResult } from "./follow.ts";

/** In seconds. Nobody has to approve these transactions, so they expire sooner than those of `Escrow`. */
const VALIDITY = 120;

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
  readonly #connection: Connection;
  readonly #delays: readonly number[];

  /** @param delays - waits between two attempts, in milliseconds. */
  constructor(rpcUrl: string, delays: readonly number[] = DELAYS) {
    this.#connection = new Connection(rpcUrl);
    this.#delays = delays;
  }

  /**
   * Asks the server again when it does not answer. Never use it to send.
   *
   * @throws UserError if the server belongs to another network, where nothing of the project exists.
   */
  read<T>(request: (server: Server) => Promise<T>): Promise<T> {
    return retry(() => this.#connection.ask(request), this.#delays);
  }

  /** Runs an operation without sending it. */
  async simulate(
    address: string,
    operation: xdr.Operation,
    resources?: Resources,
  ): Promise<{ error: string } | { error: null; transaction: Transaction; resources: Resources }> {
    const draft = await this.build(address, operation, resources);
    const simulation = await this.read((server) => server.simulateTransaction(draft));
    if (Api.isSimulationError(simulation)) return { error: simulation.error };
    return {
      error: null,
      transaction: assembleTransaction(draft, simulation).build(),
      resources: simulation.transactionData.build(),
    };
  }

  /** Builds a transaction that declares `resources`, without checking what it does. */
  async build(address: string, operation: xdr.Operation, resources?: Resources): Promise<Transaction> {
    const account = await this.read((server) => readAccount(server, address));
    if (!account) throw new UserError(`The account ${address} does not exist on testnet.`);
    // This computer's clock may be wrong, and the network would refuse the transaction.
    const now = await this.read(readLedgerTime);
    return buildTransaction(account, operation, now + VALIDITY, resources);
  }

  /**
   * Signs and sends a transaction, then waits for its result. When no answer
   * comes, sends the very same one again: the network applies it once at most.
   *
   * Signing and reading the server's answer are shared with `sendTransaction`.
   * What follows an answer is not, on purpose:
   *
   * - a lost answer: `Escrow` stops there, and its caller follows the
   *   transaction by its hash, across reloads and tabs. Nothing else follows it here;
   * - a failure on the network: an error there, a result here, since the demo
   *   sends claims that must fail;
   * - the wait: 40 seconds there, for someone who is watching; until the
   *   transaction has expired here. A result that is still missing then is
   *   reported as unknown, never as a failure: it may have passed.
   */
  async submit(signer: Signer, transaction: Transaction): Promise<Outcome> {
    const { signed, hash } = await signTransaction(signer, transaction);
    // Once an answer was lost, the transaction may have passed: any later
    // refusal can come from that, and only its result tells.
    let maybeSent = false;
    try {
      await retry(async () => {
        const { answer } = await this.#connection.ask((server) => handOver(server, signed));
        if (answer === "lost") {
          maybeSent = true;
          throw new ConnectionError("No answer");
        }
        if (answer === "busy") {
          throw new ConnectionError(
            `Testnet is too busy and did not take transaction ${hash}: it changed nothing. Try again in a minute.`,
          );
        }
        if (answer === "refused") {
          throw new UserError(`Testnet refused transaction ${hash} before running it: nothing changed.`);
        }
      }, this.#delays);
    } catch (error) {
      if (!maybeSent) throw error;
    }

    let result;
    try {
      result = await this.read((server) => server.pollTransaction(hash, { attempts: VALIDITY + 10 }));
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
