import type { Account } from "@stellar/stellar-sdk/base";
import { Server } from "@stellar/stellar-sdk/rpc";
import { NETWORK } from "./deployments.ts";
import { readAccount, readLedgerTime } from "./ledger.ts";
import { ConnectionError, UserError } from "./user-error.ts";

/** In milliseconds. The longest that a server can take to answer one request. */
export const ANSWER_TIMEOUT = 30_000;

/** A Stellar server, asked nothing before it proved to be on testnet. */
export class Connection {
  /** Names the server in messages: its full address may hold an access key. */
  readonly host: string;
  readonly #server: Server;
  #checkedNetwork: Promise<void> | undefined;

  /** @param timeout - for each request, sent transactions included: one without an answer may have passed. */
  constructor(rpcUrl: string, timeout = ANSWER_TIMEOUT) {
    const { host, protocol } = new URL(rpcUrl);
    this.host = host;
    this.#server = new Server(rpcUrl, { allowHttp: protocol === "http:", timeout });
  }

  /**
   * Sends a request to the server.
   *
   * @param failure - thrown when no answer comes, in place of the SDK's error,
   * which could show the server's full address.
   * @throws UserError if the server belongs to another network.
   */
  async ask<T>(request: (server: Server) => Promise<T>, failure?: UserError): Promise<T> {
    await this.#requireTestnet();
    return this.#reach(request, failure);
  }

  /** Returns what the network's latest ledger says the time is, in Unix seconds. */
  ledgerTime(): Promise<number> {
    return this.ask(readLedgerTime);
  }

  /** Reads an account; returns null when it does not exist. */
  findAccount(address: string): Promise<Account | null> {
    return this.ask((server) => readAccount(server, address));
  }

  #requireTestnet(): Promise<void> {
    this.#checkedNetwork ??= this.#reach((server) => server.getNetwork()).then(({ passphrase }) => {
      if (passphrase !== NETWORK.passphrase) {
        throw new UserError(
          `${this.host} is not a testnet server. Bumptip only runs on testnet: unset STELLAR_RPC_URL or give a testnet address.`,
        );
      }
    });
    // A lost connection says nothing about the network: the next call asks again.
    this.#checkedNetwork.catch(() => (this.#checkedNetwork = undefined));
    return this.#checkedNetwork;
  }

  async #reach<T>(
    request: (server: Server) => Promise<T>,
    failure: UserError = new ConnectionError(
      `Could not get an answer from the Stellar server ${this.host}. It may be busy or down: check your connection, then try again in a minute.`,
    ),
  ): Promise<T> {
    try {
      return await request(this.#server);
    } catch {
      throw failure;
    }
  }
}
