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
import { NETWORK, TEST_DEPLOYMENT, transactionUrl } from "./deployments.ts";
import { explainEscrowError } from "./escrow-errors.ts";
import { readAccount, readLedgerTime, wasTurnedAway } from "./ledger.ts";
import { retry } from "./retry.ts";
import { ConnectionError, UnconfirmedError, UserError } from "./user-error.ts";

/** In stroops: 0.01 XLM, so that a busy testnet does not delay the transaction. */
const MAX_INCLUSION_FEE = "100000";
/** In seconds. Someone has to read and approve it in a wallet meanwhile. */
const TRANSACTION_TIMEOUT = 180;
/** In seconds. How far behind each other the servers that answer may be. */
const CLOCK_MARGIN = 300;
/** The network refuses larger transactions once submitted: see docs/contract.md. */
export const MAX_PAYMENTS = 35;
/** Servers read about 10,000 ledgers per request and keep about 121,000. */
const MAX_HISTORY_PAGES = 30;
/** Simulations need a source account but never check that it exists. */
const NO_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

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

/** What is needed to look for a transaction later: see {@link Escrow.findOutcome}. */
export interface SignedTransaction {
  hash: string;
  /** Unix time in seconds after which the network no longer takes it. */
  validUntil: number;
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

/** One line of a `fund` call, in the token's smallest unit. */
export interface Payment {
  package: string;
  amount: bigint;
}

/** What one payer has waiting for a package in a token. */
export interface Deposit {
  amount: bigint;
  /** Unix time in seconds of the payer's latest payment. */
  fundedAt: number;
}

/** Something that happened to a package in the contract. */
export type PackageEvent = { hash: string; time: number } & (
  | { type: "funded" | "refunded"; payer: string; token: string; amount: bigint }
  | { type: "claimed"; sequence: number; payout: string; releaseAt: number }
  | { type: "released"; payout: string; token: string; amount: bigint }
);

/** The events a server still has: it forgets them after a few days. */
export interface History {
  /** Unix time in seconds of the oldest ledger the server knows. */
  since: number;
  /** Newest first. */
  events: PackageEvent[];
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
  readonly #testData: boolean;
  readonly #resendDelays: readonly number[];
  #checkedNetwork: Promise<void> | undefined;

  /**
   * @param resendDelays - waits, in milliseconds, before the same signed
   * transaction is sent again when the server refuses it because it is busy.
   */
  constructor(
    contractId: string,
    rpcUrl: string = NETWORK.rpcUrl,
    resendDelays: readonly number[] = [],
  ) {
    this.#resendDelays = resendDelays;
    this.#contract = new Contract(contractId);
    this.#testData = contractId === TEST_DEPLOYMENT.contractId;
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

  /** Returns what a payer has waiting for the package in a token. */
  async getDeposit(payer: string, name: string, token: string): Promise<Deposit | null> {
    const deposit = await this.#read<RawDeposit | null>(
      "get_deposit",
      new Address(payer).toScVal(),
      text(name),
      new Address(token).toScVal(),
    );
    return deposit ? { amount: deposit.amount, fundedAt: Number(deposit.funded_at) } : null;
  }

  /** Returns what the network's latest ledger says the time is, in Unix seconds. */
  async ledgerTime(): Promise<number> {
    await this.#requireTestnet();
    return this.#reach(() => readLedgerTime(this.#server));
  }

  /** Returns what an account can pay in a token. Fails if the account or its trustline is missing. */
  async tokenBalance(owner: string, token: string): Promise<bigint> {
    const call = new Contract(token).call("balance", new Address(owner).toScVal());
    return this.#readOperation(call);
  }

  /** Reads what happened to a package, as far back as the server remembers. */
  async history(name: string): Promise<History> {
    await this.#requireTestnet();
    const topics = [["claimed"], ["released"], ["funded", "*"], ["refunded", "*"]].map(
      ([event, ...rest]) => [
        nativeToScVal(event, { type: "symbol" }).toXDR("base64"),
        text(name).toXDR("base64"),
        ...rest,
      ],
    );
    const filters: Api.EventFilter[] = [
      { type: "contract", contractIds: [this.#contract.contractId()], topics },
    ];
    const events: PackageEvent[] = [];
    const { oldestLedger } = await this.#reach(() => this.#server.getHealth());
    // The oldest ledger may be dropped before the request arrives.
    let page = await this.#reach(() =>
      this.#server.getEvents({ filters, startLedger: oldestLedger + 20 }),
    );
    const since = Number(page.oldestLedgerCloseTime);
    for (let count = 1; ; count++) {
      events.push(...page.events.map(readEvent));
      if (ledgerOf(page.cursor) >= page.latestLedger) break;
      if (count === MAX_HISTORY_PAGES) {
        throw new UserError("This package has too much recent activity to list here.");
      }
      const { cursor } = page;
      page = await this.#reach(() => this.#server.getEvents({ filters, cursor }));
    }
    return { since, events: events.reverse() };
  }

  /**
   * Looks for a transaction whose result was not received.
   *
   * @param validUntil - from {@link UnconfirmedError}.
   * @returns `expired` when it did not pass and never will, `forgotten` when
   * nobody can tell from this server: it no longer keeps that period, or no
   * transaction can have this expiry, which was then altered.
   */
  async findOutcome(
    hash: string,
    validUntil: number,
  ): Promise<"passed" | "failed" | "expired" | "forgotten" | "unknown"> {
    await this.#requireTestnet();
    const found = await this.#reach(() => this.#server.getTransaction(hash));
    if (found.status === Api.GetTransactionStatus.SUCCESS) return "passed";
    if (found.status === Api.GetTransactionStatus.FAILED) return "failed";
    // Transactions are dated with the network's time, never with this computer's.
    const now = Number(found.latestLedgerCloseTime);
    if (validUntil > now + TRANSACTION_TIMEOUT + CLOCK_MARGIN) return "forgotten";
    if (now <= validUntil) return "unknown";
    const signedAfter = validUntil - TRANSACTION_TIMEOUT - CLOCK_MARGIN;
    return Number(found.oldestLedgerCloseTime) <= signedAfter ? "expired" : "forgotten";
  }

  /** Puts money aside for several packages, {@link MAX_PAYMENTS} at most, in one transaction. */
  async fund(signer: Signer, token: string, payments: Payment[]): Promise<Receipt<null>> {
    if (payments.length > MAX_PAYMENTS) {
      throw new UserError(`One payment covers ${MAX_PAYMENTS} packages at most. Remove some.`);
    }
    return this.#send(signer, "fund", ...fundArguments(signer.address, token, payments));
  }

  /**
   * Tries a payment without sending it, and returns the most its network fee
   * can be, in stroops. Fails for the reasons that would make the payment fail.
   */
  async fundFee(payer: string, token: string, payments: Payment[]): Promise<bigint> {
    const call = this.#contract.call("fund", ...fundArguments(payer, token, payments));
    const draft = this.#build(new Account(payer, "0"), call);
    return BigInt(assembleTransaction(draft, await this.#simulate(draft)).build().fee);
  }

  /** Gives the signer back what they have waiting for a package in a token. */
  refund(signer: Signer, name: string, token: string): Promise<Receipt<bigint>> {
    return this.#send(
      signer,
      "refund",
      new Address(signer.address).toScVal(),
      text(name),
      new Address(token).toScVal(),
    );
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

  /**
   * Tells whether an account exists. One that does not can still receive XLM:
   * a release of 1 XLM created it on testnet (protocol 30, 2026-12-25). So a
   * missing account does not stop money sent to a wrong address.
   */
  async accountExists(address: string): Promise<boolean> {
    return (await this.#findAccount(address)) !== null;
  }

  async #read<T>(method: string, ...args: xdr.ScVal[]): Promise<T> {
    return this.#readOperation(this.#contract.call(method, ...args));
  }

  async #readOperation<T>(operation: xdr.Operation): Promise<T> {
    const transaction = this.#build(new Account(NO_ACCOUNT, "0"), operation);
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
    // The computer's clock may be wrong: the network would refuse the transaction,
    // or could still take it after this program believes that it expired.
    const validUntil = (await this.ledgerTime()) + TRANSACTION_TIMEOUT;
    const draft = this.#build(account, this.#contract.call(method, ...args), validUntil);
    const prepared = assembleTransaction(draft, await this.#simulate(draft)).build();
    const signed = TransactionBuilder.fromXDR(
      await signer.sign(prepared.toXDR()),
      NETWORK.passphrase,
    );

    // Known before sending: an answer that never comes does not mean a refusal.
    const hash = toHex(signed.hash());
    if (hash !== toHex(prepared.hash())) {
      throw new UserError("The wallet signed another transaction than this one. Nothing was sent.");
    }
    signer.beforeSend?.({ hash, validUntil });
    const unconfirmed = (message: string) => new UnconfirmedError(message, hash, validUntil);
    const lost = unconfirmed(
      `The connection to ${this.#host} dropped after transaction ${hash} was sent, so it may have passed. Look at ${transactionUrl(hash)} before you try again.`,
    );
    // Only a busy server throws a ConnectionError here, and it took nothing. The
    // same envelope goes again: whatever happens, it can only pass once.
    const send = async () => {
      let status: Api.SendTransactionStatus | "429";
      try {
        ({ status } = await this.#server.sendTransaction(signed));
      } catch (error) {
        if (!wasTurnedAway(error)) throw lost;
        status = "429";
      }
      if (status === "429" || status === "TRY_AGAIN_LATER") {
        throw new ConnectionError(
          `Testnet is busy and did not take transaction ${hash} (${status}). Nothing changed: try again in a minute.`,
        );
      }
      if (status === "ERROR") {
        throw new UserError(
          `Testnet refused transaction ${hash} (${status}). Nothing changed: try again in a minute.`,
        );
      }
    };
    await retry(send, this.#resendDelays).catch((error: UserError) => {
      // It was sent again enough: callers must not start over with a new transaction.
      throw error instanceof ConnectionError ? new UserError(error.message) : error;
    });
    const outcome = await this.#reach(
      () => this.#server.pollTransaction(hash, { attempts: 40 }),
      lost,
    );
    if (outcome.status === Api.GetTransactionStatus.NOT_FOUND) {
      throw unconfirmed(
        `Transaction ${hash} is not confirmed yet. Look at ${transactionUrl(hash)} before you try again.`,
      );
    }
    if (outcome.status === Api.GetTransactionStatus.FAILED) {
      throw new UserError(
        `Transaction ${hash} failed. The package's state may have changed meanwhile: look at it again before you retry.`,
      );
    }
    return { hash, value: scValToNative(outcome.returnValue!) as T };
  }

  /** @param validUntil - 0, for no limit, is enough for what is only simulated. */
  #build(source: Account, operation: xdr.Operation, validUntil = 0): Transaction {
    return new TransactionBuilder(source, {
      fee: MAX_INCLUSION_FEE,
      networkPassphrase: NETWORK.passphrase,
    })
      .addOperation(operation)
      .setTimebounds(0, validUntil)
      .build();
  }

  async #simulate(transaction: Transaction) {
    await this.#requireTestnet();
    const simulation = await this.#reach(() => this.#server.simulateTransaction(transaction));
    if (Api.isSimulationError(simulation)) {
      throw explainEscrowError(simulation.error, this.#testData);
    }
    return simulation;
  }

  async #findAccount(address: string): Promise<Account | null> {
    await this.#requireTestnet();
    return this.#reach(() => readAccount(this.#server, address));
  }

  #requireTestnet(): Promise<void> {
    this.#checkedNetwork ??= this.#reach(() => this.#server.getNetwork()).then(
      ({ passphrase }) => {
        if (passphrase !== NETWORK.passphrase) {
          throw new UserError(
            `${this.#host} is not a testnet server. Bumptip only runs on testnet: unset STELLAR_RPC_URL or give a testnet address.`,
          );
        }
      },
    );
    // A lost connection says nothing about the network: the next call asks again.
    this.#checkedNetwork.catch(() => (this.#checkedNetwork = undefined));
    return this.#checkedNetwork;
  }

  /** The address of the server may hold an access key, so errors only name its host. */
  async #reach<T>(
    request: () => Promise<T>,
    failure: UserError = new ConnectionError(
      `Could not get an answer from the Stellar server ${this.#host}. Check your connection and try again.`,
    ),
  ): Promise<T> {
    try {
      return await request();
    } catch {
      throw failure;
    }
  }
}

interface RawClaim {
  sequence: bigint;
  payout: string;
  release_at: bigint;
}

interface RawDeposit {
  amount: bigint;
  funded_at: bigint;
}

function readClaim({ sequence, payout, release_at }: RawClaim): StandingClaim {
  return { sequence: Number(sequence), payout, releaseAt: Number(release_at) };
}

function fundArguments(payer: string, token: string, payments: Payment[]): xdr.ScVal[] {
  return [
    new Address(payer).toScVal(),
    new Address(token).toScVal(),
    nativeToScVal(
      payments.map(({ package: name, amount }) => ({ package: name, amount })),
      { type: { package: ["symbol", "string"], amount: ["symbol", "i128"] } },
    ),
  ];
}

function readEvent({ topic, value, txHash, ledgerClosedAt }: Api.EventResponse): PackageEvent {
  const [type, , payer] = topic.map((entry) => scValToNative(entry) as string);
  const base = { hash: txHash, time: Math.floor(Date.parse(ledgerClosedAt) / 1000) };
  const data = scValToNative(value) as RawClaim & { token: string; amount: bigint };
  switch (type) {
    case "claimed":
      return { ...base, type, ...readClaim(data) };
    case "released":
      return { ...base, type, payout: data.payout, token: data.token, amount: data.amount };
    case "funded":
    case "refunded":
      return { ...base, type, payer: payer!, token: data.token, amount: data.amount };
    default:
      throw new Error(`Unexpected contract event: ${type}`);
  }
}

/** A cursor starts with a number whose upper 32 bits are a ledger. */
function ledgerOf(cursor: string): number {
  return Number(BigInt(cursor.split("-")[0]!) >> 32n);
}

function text(value: string): xdr.ScVal {
  return nativeToScVal(value, { type: "string" });
}
