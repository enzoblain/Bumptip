import {
  scValToNative,
  TransactionBuilder,
  type Account,
  type FeeBumpTransaction,
  type SorobanDataBuilder,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk/base";
import { Api, type Server } from "@stellar/stellar-sdk/rpc";
import { toHex } from "./bytes.ts";
import type { Connection } from "./connection.ts";
import { NETWORK, transactionUrl } from "./deployments.ts";
import { retry } from "./retry.ts";
import type { Signer } from "./signer.ts";
import { ConnectionError, UnconfirmedError, UserError } from "./user-error.ts";

/** In stroops: 0.01 XLM, so that a busy testnet does not delay the transaction. */
const MAX_INCLUSION_FEE = "100000";
/** In seconds. Someone has to read and approve it in a wallet meanwhile. */
export const TRANSACTION_TIMEOUT = 180;
/** In seconds. How far behind each other the servers that answer may be. */
const CLOCK_MARGIN = 300;
/** One a second: far longer than testnet takes to close a ledger. */
const RESULT_ATTEMPTS = 40;

/** The resources and the fee a transaction declares. */
export type Resources = ReturnType<SorobanDataBuilder["build"]>;

/** A transaction the network accepted. */
export interface Receipt<T> {
  hash: string;
  value: T;
}

/** How a transaction whose result was not received ended, as far as a server can tell. */
export type LateOutcome = "passed" | "failed" | "expired" | "forgotten" | "unknown";

/**
 * Builds a transaction for testnet.
 *
 * @param validUntil - in Unix seconds. 0, for no limit, is enough for what is only simulated.
 * @param resources - what it declares, when no simulation will tell.
 */
export function buildTransaction(
  source: Account,
  operation: xdr.Operation,
  validUntil: number,
  resources?: Resources,
): Transaction {
  const builder = new TransactionBuilder(source, {
    fee: MAX_INCLUSION_FEE,
    networkPassphrase: NETWORK.passphrase,
  })
    .addOperation(operation)
    .setTimebounds(0, validUntil);
  if (resources) builder.setSorobanData(resources);
  return builder.build();
}

/**
 * Has a transaction signed, and reads its hash: it must be known before
 * sending, as an answer that never comes does not mean a refusal.
 *
 * @throws UserError if the wallet signed something else than what it was given.
 */
export async function signTransaction(
  signer: Signer,
  transaction: Transaction,
): Promise<{ signed: Transaction | FeeBumpTransaction; hash: string }> {
  const signed = TransactionBuilder.fromXDR(
    await signer.sign(transaction.toXDR()),
    NETWORK.passphrase,
  );
  const hash = toHex(signed.hash());
  if (hash !== toHex(transaction.hash())) {
    throw new UserError("The wallet signed another transaction than this one. Nothing was sent.");
  }
  return { signed, hash };
}

/**
 * Has a transaction signed, sends it and waits for its result.
 *
 * @param validUntil - when the transaction expires, by the network's time.
 * @param resendDelays - waits, in milliseconds, before the same signed
 * transaction is sent again when the server refuses it because it is busy.
 * @throws UnconfirmedError once it was sent and its result is not known. After
 * any other error, it moved no money and never will.
 */
export async function sendTransaction<T>(
  connection: Connection,
  signer: Signer,
  transaction: Transaction,
  validUntil: number,
  resendDelays: readonly number[],
): Promise<Receipt<T>> {
  const { signed, hash } = await signTransaction(signer, transaction);
  signer.beforeSend?.({ hash, validUntil });

  const lost = new UnconfirmedError(
    `The connection to ${connection.host} dropped after transaction ${hash} was sent, so it may have passed. Look at ${transactionUrl(hash)} before you try again.`,
    hash,
    validUntil,
  );
  // Only a busy server throws a ConnectionError here, and it took nothing. The
  // same envelope goes again: whatever happens, it can only pass once.
  const send = async () => {
    const { answer, status } = await connection.ask((server) => handOver(server, signed), lost);
    if (answer === "lost") throw lost;
    if (answer === "busy") {
      throw new ConnectionError(
        `Testnet is busy and did not take transaction ${hash} (${status}). Nothing changed: try again in a minute.`,
      );
    }
    if (answer === "refused") {
      throw new UserError(
        `Testnet refused transaction ${hash} (${status}) and did not run it. ${explainRefusal(status)}`,
      );
    }
  };
  await retry(send, resendDelays).catch((error: UserError) => {
    // It was sent again enough: callers must not start over with a new transaction.
    throw error instanceof ConnectionError ? new UserError(error.message) : error;
  });

  const result = await connection.ask(
    (server) => server.pollTransaction(hash, { attempts: RESULT_ATTEMPTS }),
    lost,
  );
  if (result.status === Api.GetTransactionStatus.NOT_FOUND) {
    throw new UnconfirmedError(
      `Transaction ${hash} is not confirmed yet. Look at ${transactionUrl(hash)} before you try again.`,
      hash,
      validUntil,
    );
  }
  if (result.status === Api.GetTransactionStatus.FAILED) {
    throw new UserError(
      `Transaction ${hash} failed. The package's state may have changed meanwhile: look at it again before you retry.`,
    );
  }
  return { hash, value: scValToNative(result.returnValue!) as T };
}

/**
 * Hands a signed transaction to a server, once, and tells what became of it:
 *
 * - `taken`: the network will run it, or already has it;
 * - `busy`: the server took nothing, so the same transaction can be sent again;
 * - `refused`: the network will not run it as it is, and `status` is its reason, such as `txBadSeq`;
 * - `lost`: no answer came, so it may have been taken.
 */
export async function handOver(
  server: Server,
  signed: Transaction | FeeBumpTransaction,
): Promise<{ answer: "taken" | "busy" | "refused" | "lost"; status?: string }> {
  let status: Api.SendTransactionStatus;
  let errorResult: Api.SendTransactionResponse["errorResult"];
  try {
    ({ status, errorResult } = await server.sendTransaction(signed));
  } catch (error) {
    return wasTurnedAway(error) ? { answer: "busy", status: "429" } : { answer: "lost" };
  }
  if (status === "TRY_AGAIN_LATER") return { answer: "busy", status };
  if (status === "ERROR") return { answer: "refused", status: errorResult?.result.type ?? status };
  return { answer: "taken", status };
}

/** Says what to do about a transaction that the network refused to run, from the reason it gave. */
function explainRefusal(reason: string | undefined): string {
  switch (reason) {
    case "txInsufficientBalance":
      return "The signing account does not have enough XLM for the network fee, on top of the reserve that it must keep. Add XLM to it, then try again.";
    case "txBadSeq":
      return "The signing account probably sent another transaction meanwhile. Look at its latest transactions, then start again if you still need to.";
    case "txTooLate":
      return `It had expired: it must be signed and sent within ${TRANSACTION_TIMEOUT / 60} minutes. Start again, and approve it sooner.`;
    case "txInsufficientFee":
      return "Testnet is busy and asks for a higher fee than Bumptip offers. Try again later.";
    default:
      return "Trying again may give the same answer: the code in brackets is the network's reason.";
  }
}

/**
 * Tells whether a failed request was turned away for coming too often (429),
 * before the server looked at it. Any other failure may hide a request that
 * was taken: only its answer was lost.
 */
function wasTurnedAway(error: unknown): boolean {
  return (error as { response?: { status?: unknown } } | null)?.response?.status === 429;
}

/** Looks for a transaction whose result was not received: see `Escrow.findOutcome`. */
export async function findOutcome(
  connection: Connection,
  hash: string,
  validUntil: number,
): Promise<LateOutcome> {
  const found = await connection.ask((server) => server.getTransaction(hash));
  if (found.status === Api.GetTransactionStatus.SUCCESS) return "passed";
  if (found.status === Api.GetTransactionStatus.FAILED) return "failed";
  // Transactions are dated with the network's time, never with this computer's.
  const now = Number(found.latestLedgerCloseTime);
  if (validUntil > now + TRANSACTION_TIMEOUT + CLOCK_MARGIN) return "forgotten";
  if (now <= validUntil) return "unknown";
  const signedAfter = validUntil - TRANSACTION_TIMEOUT - CLOCK_MARGIN;
  return Number(found.oldestLedgerCloseTime) <= signedAfter ? "expired" : "forgotten";
}
