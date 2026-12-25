import {
  Account,
  Address,
  Contract,
  nativeToScVal,
  scValToNative,
  TransactionBuilder,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk/base";
import { Api, assembleTransaction, Server } from "@stellar/stellar-sdk/rpc";
import { toHex, type Bytes } from "./bytes.ts";
import { NETWORK, transactionUrl } from "./deployments.ts";
import { explainEscrowError } from "./escrow-errors.ts";
import { UserError } from "./user-error.ts";

/** In stroops: 0.01 XLM, so that a busy testnet does not delay the transaction. */
const MAX_INCLUSION_FEE = "100000";
const TRANSACTION_TIMEOUT = 60;
/** Simulations need a source account but never check that it exists. */
const NO_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** Signs transactions: a secret key, the stellar CLI or a browser wallet. */
export interface Signer {
  address: string;
  /** Takes and returns a transaction envelope in base64 XDR. */
  sign(transaction: string): Promise<string>;
}

/** A package's standing claim. */
export interface StandingClaim {
  sequence: number;
  payout: string;
  /** Unix time in seconds. */
  releaseAt: number;
}

/** What `claim` needs from a published version. */
export interface ClaimProof {
  package: string;
  version: string;
  integrity: string;
  signature: Bytes;
}

/** A transaction the network accepted. */
export interface Receipt<T> {
  hash: string;
  value: T;
}

/** Calls one escrow contract, on testnet only. */
export class Escrow {
  readonly #contract: Contract;
  readonly #server: Server;
  readonly #host: string;
  #checkedNetwork: Promise<void> | undefined;

  constructor(contractId: string, rpcUrl: string = NETWORK.rpcUrl) {
    this.#contract = new Contract(contractId);
    const { host, protocol } = new URL(rpcUrl);
    this.#host = host;
    this.#server = new Server(rpcUrl, { allowHttp: protocol === "http:" });
  }

  /** Returns the npm key claims are checked against now. */
  npmKey(): Promise<Uint8Array> {
    return this.#read("npm_key");
  }

  /** Returns the package's standing claim, released or not. */
  async getClaim(name: string): Promise<StandingClaim | null> {
    const claim = await this.#read<RawClaim | null>("get_claim", text(name));
    return claim ? readClaim(claim) : null;
  }

  /** Returns what waits for the package in a token, in its smallest unit. */
  balance(name: string, token: string): Promise<bigint> {
    return this.#read("balance", text(name), new Address(token).toScVal());
  }

  /** Records a published claim and starts its public delay. */
  async claim(signer: Signer, proof: ClaimProof): Promise<Receipt<StandingClaim>> {
    const { hash, value } = await this.#send<RawClaim>(
      signer,
      "claim",
      text(proof.package),
      text(proof.version),
      text(proof.integrity),
      nativeToScVal(proof.signature),
    );
    return { hash, value: readClaim(value) };
  }

  /** Sends what waits for the package in a token to the claimed address. */
  release(signer: Signer, name: string, token: string): Promise<Receipt<bigint>> {
    return this.#send(signer, "release", text(name), new Address(token).toScVal());
  }

  /** Tells whether an account exists: one that does not cannot receive money. */
  async accountExists(address: string): Promise<boolean> {
    return (await this.#findAccount(address)) !== null;
  }

  async #read<T>(method: string, ...args: xdr.ScVal[]): Promise<T> {
    const transaction = this.#build(new Account(NO_ACCOUNT, "0"), method, args);
    const { result } = await this.#simulate(transaction);
    return scValToNative(result!.retval) as T;
  }

  async #send<T>(signer: Signer, method: string, ...args: xdr.ScVal[]): Promise<Receipt<T>> {
    await this.#requireTestnet();
    const account = await this.#findAccount(signer.address);
    if (!account) {
      throw new UserError(
        `The signing account ${signer.address} does not exist on testnet. Create it at https://friendbot.stellar.org/?addr=${signer.address}`,
      );
    }
    const draft = this.#build(account, method, args);
    const prepared = assembleTransaction(draft, await this.#simulate(draft)).build();
    const signed = TransactionBuilder.fromXDR(
      await signer.sign(prepared.toXDR()),
      NETWORK.passphrase,
    );

    // Known before sending: an answer that never comes does not mean a refusal.
    const hash = toHex(signed.hash());
    const lost = `The connection to ${this.#host} dropped after transaction ${hash} was sent, so it may have passed. Look at ${transactionUrl(hash)} before you try again.`;
    const { status } = await this.#reach(() => this.#server.sendTransaction(signed), lost);
    if (status === "ERROR" || status === "TRY_AGAIN_LATER") {
      throw new UserError(
        `Testnet did not take the transaction (${status}). Nothing changed: try again in a minute.`,
      );
    }
    const outcome = await this.#reach(
      () => this.#server.pollTransaction(hash, { attempts: 40 }),
      lost,
    );
    if (outcome.status === Api.GetTransactionStatus.NOT_FOUND) {
      throw new UserError(
        `Transaction ${hash} is not confirmed yet. Look at ${transactionUrl(hash)} before you try again.`,
      );
    }
    if (outcome.status === Api.GetTransactionStatus.FAILED) {
      throw new UserError(
        `Transaction ${hash} failed. The package's state may have changed meanwhile: run the command again to see it.`,
      );
    }
    return { hash, value: scValToNative(outcome.returnValue!) as T };
  }

  #build(source: Account, method: string, args: xdr.ScVal[]): Transaction {
    return new TransactionBuilder(source, {
      fee: MAX_INCLUSION_FEE,
      networkPassphrase: NETWORK.passphrase,
    })
      .addOperation(this.#contract.call(method, ...args))
      .setTimeout(TRANSACTION_TIMEOUT)
      .build();
  }

  async #simulate(transaction: Transaction) {
    await this.#requireTestnet();
    const simulation = await this.#reach(() => this.#server.simulateTransaction(transaction));
    if (Api.isSimulationError(simulation)) throw explainEscrowError(simulation.error);
    return simulation;
  }

  async #findAccount(address: string): Promise<Account | null> {
    await this.#requireTestnet();
    return this.#reach(async () => {
      try {
        return await this.#server.getAccount(address);
      } catch (error) {
        if (error instanceof Error && /not found/i.test(error.message)) return null;
        throw error;
      }
    });
  }

  #requireTestnet(): Promise<void> {
    return (this.#checkedNetwork ??= this.#reach(() => this.#server.getNetwork()).then(
      ({ passphrase }) => {
        if (passphrase !== NETWORK.passphrase) {
          throw new UserError(
            `${this.#host} is not a testnet server. Bumptip only runs on testnet: unset STELLAR_RPC_URL or give a testnet address.`,
          );
        }
      },
    ));
  }

  /** The address of the server may hold an access key, so errors only name its host. */
  async #reach<T>(
    request: () => Promise<T>,
    failure = `Could not get an answer from the Stellar server ${this.#host}. Check your connection and try again.`,
  ): Promise<T> {
    try {
      return await request();
    } catch {
      throw new UserError(failure);
    }
  }
}

interface RawClaim {
  sequence: bigint;
  payout: string;
  release_at: bigint;
}

function readClaim({ sequence, payout, release_at }: RawClaim): StandingClaim {
  return { sequence: Number(sequence), payout, releaseAt: Number(release_at) };
}

function text(value: string): xdr.ScVal {
  return nativeToScVal(value, { type: "string" });
}
