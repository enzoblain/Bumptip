import { Account, Contract, scValToNative, type Transaction, type xdr } from "@stellar/stellar-sdk/base";
import { Api, assembleTransaction } from "@stellar/stellar-sdk/rpc";
import { Connection } from "./connection.ts";
import {
  address,
  claimArguments,
  fundArguments,
  readClaim,
  readDeposit,
  text,
  type ClaimProof,
  type Deposit,
  type Payment,
  type RawClaim,
  type RawDeposit,
  type StandingClaim,
} from "./contract-values.ts";
import { friendbotUrl, NETWORK, TEST_DEPLOYMENT, XLM } from "./deployments.ts";
import { explainEscrowError } from "./escrow-errors.ts";
import { formatAmount } from "./format.ts";
import { readHistory, type History } from "./history.ts";
import { spendableXlm } from "./ledger.ts";
import type { Signer } from "./signer.ts";
import {
  buildTransaction,
  findOutcome,
  sendTransaction,
  TRANSACTION_TIMEOUT,
  type LateOutcome,
  type Receipt,
} from "./transactions.ts";
import { InsufficientBalance, UserError } from "./user-error.ts";

/** The network refuses larger transactions once submitted: see docs/contract.md. */
export const MAX_PAYMENTS = 35;
/** Simulations need a source account but never check that it exists. */
const NO_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** Calls one escrow contract, on testnet only. */
export class Escrow {
  readonly #connection: Connection;
  readonly #contract: Contract;
  readonly #testData: boolean;
  readonly #resendDelays: readonly number[];

  /**
   * @param resendDelays - waits, in milliseconds, before the same signed
   * transaction is sent again when the server refuses it because it is busy.
   */
  constructor(
    contractId: string,
    rpcUrl: string = NETWORK.rpcUrl,
    resendDelays: readonly number[] = [],
  ) {
    this.#connection = new Connection(rpcUrl);
    this.#contract = new Contract(contractId);
    this.#testData = contractId === TEST_DEPLOYMENT.contractId;
    this.#resendDelays = resendDelays;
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
    return this.#read("balance", text(name), address(token));
  }

  /** Returns what a payer has waiting for the package in a token. */
  async getDeposit(payer: string, name: string, token: string): Promise<Deposit | null> {
    const deposit = await this.#read<RawDeposit | null>(
      "get_deposit",
      address(payer),
      text(name),
      address(token),
    );
    return deposit ? readDeposit(deposit) : null;
  }

  /** Returns what the network's latest ledger says the time is, in Unix seconds. */
  ledgerTime(): Promise<number> {
    return this.#connection.ledgerTime();
  }

  /** Returns what an account can pay in a token. Fails if the account or its trustline is missing. */
  async tokenBalance(owner: string, token: string): Promise<bigint> {
    return this.#readOperation(new Contract(token).call("balance", address(owner)));
  }

  /** Reads what happened to a package, as far back as the server remembers. */
  history(name: string): Promise<History> {
    return readHistory(this.#connection, this.#contract.contractId(), name);
  }

  /**
   * Looks for a transaction whose result was not received.
   *
   * @param validUntil - from `UnconfirmedError`.
   * @returns `expired` when it did not pass and never will, `forgotten` when
   * nobody can tell from this server: it no longer keeps that period, or no
   * transaction can have this expiry, which was then altered.
   */
  findOutcome(hash: string, validUntil: number): Promise<LateOutcome> {
    return findOutcome(this.#connection, hash, validUntil);
  }

  /**
   * Tells whether an account exists. One that does not can still receive XLM:
   * a release of 1 XLM created it on testnet (protocol 30, 2026-12-25). So a
   * missing account does not stop money sent to a wrong address.
   */
  async accountExists(account: string): Promise<boolean> {
    return (await this.#connection.findAccount(account)) !== null;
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
   *
   * @throws InsufficientBalance if a payment in XLM would not leave enough for that fee.
   */
  async fundFee(payer: string, token: string, payments: Payment[]): Promise<bigint> {
    const call = this.#contract.call("fund", ...fundArguments(payer, token, payments));
    const draft = buildTransaction(new Account(payer, "0"), call, 0);
    const simulation = await this.#simulate(draft);
    const fee = BigInt(assembleTransaction(draft, simulation).build().fee);
    requireFee(simulation, payments, fee);
    return fee;
  }

  /** Gives the signer back what they have waiting for a package in a token. */
  refund(signer: Signer, name: string, token: string): Promise<Receipt<bigint>> {
    return this.#send(signer, "refund", address(signer.address), text(name), address(token));
  }

  /** Records a published claim and starts its public delay. */
  async claim(signer: Signer, proof: ClaimProof): Promise<Receipt<StandingClaim>> {
    const { hash, value } = await this.#send<RawClaim>(signer, "claim", ...claimArguments(proof));
    return { hash, value: readClaim(value) };
  }

  /** Sends what waits for the package in a token to the claimed address. */
  release(signer: Signer, name: string, token: string): Promise<Receipt<bigint>> {
    return this.#send(signer, "release", text(name), address(token));
  }

  async #read<T>(method: string, ...args: xdr.ScVal[]): Promise<T> {
    return this.#readOperation(this.#contract.call(method, ...args));
  }

  async #readOperation<T>(operation: xdr.Operation): Promise<T> {
    const draft = buildTransaction(new Account(NO_ACCOUNT, "0"), operation, 0);
    const { result } = await this.#simulate(draft);
    return scValToNative(result!.retval) as T;
  }

  async #send<T>(signer: Signer, method: string, ...args: xdr.ScVal[]): Promise<Receipt<T>> {
    const account = await this.#connection.findAccount(signer.address);
    if (!account) {
      throw new UserError(
        `The signing account ${signer.address} does not exist on testnet. Create it at ${friendbotUrl(signer.address)}`,
      );
    }
    // The computer's clock may be wrong: the network would refuse the transaction,
    // or could still take it after this program believes that it expired.
    const validUntil = (await this.ledgerTime()) + TRANSACTION_TIMEOUT;
    const draft = buildTransaction(account, this.#contract.call(method, ...args), validUntil);
    const prepared = assembleTransaction(draft, await this.#simulate(draft)).build();
    return sendTransaction(this.#connection, signer, prepared, validUntil, this.#resendDelays);
  }

  async #simulate(transaction: Transaction) {
    const simulation = await this.#connection.ask((server) =>
      server.simulateTransaction(transaction),
    );
    if (Api.isSimulationError(simulation)) {
      throw explainEscrowError(simulation.error, this.#testData);
    }
    return simulation;
  }
}

/**
 * Refuses a payment in XLM that would leave less than the fee above the
 * account's reserve. The simulation does not count the fee, but the network
 * takes it first: the transfer would then fail, and still cost the fee.
 */
function requireFee({ stateChanges = [] }: Api.SimulateTransactionSuccessResponse, payments: Payment[], fee: bigint) {
  // Only the payer's account can change, and only when it pays in XLM.
  const account = stateChanges.find(({ key }) => key.type === "account")?.after?.data;
  if (account?.type !== "account") return;
  const left = spendableXlm(account.account);
  if (left >= fee) return;
  const most = payments.reduce((sum, { amount }) => sum + amount, left - fee);
  const why = `it must also keep Stellar's reserve and pay the network fee, up to ${formatAmount(fee, XLM)}`;
  throw new InsufficientBalance(
    most > 0n
      ? `This account can pay ${formatAmount(most, XLM)} at most: ${why}. Enter a smaller amount or connect another account.`
      : `This account has too little XLM to pay anything: ${why}. Add XLM to it or connect another account.`,
  );
}
