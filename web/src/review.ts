import type { Token } from "../../cli/src/core/deployments.ts";
import type { StandingClaim } from "../../cli/src/core/contract-values.ts";
import type { Escrow } from "../../cli/src/core/escrow.ts";
import { formatAmount } from "../../cli/src/core/format.ts";
import { retry } from "../../cli/src/core/retry.ts";
import { UserError } from "../../cli/src/core/user-error.ts";
import { mapLimited } from "./concurrency.ts";
import { splitAmount, type Split } from "./payment.ts";
import type { Wallet } from "./wallet.ts";

const STELLAR_REQUESTS = 4;

/** What the visitor asked to pay. */
export interface Order {
  wallet: Wallet;
  token: Token;
  amount: bigint;
  packages: readonly string[];
}

/** The claims that stand for the packages of a payment, at a given time. */
export interface ClaimReading {
  /** The network's time, in Unix seconds. */
  now: number;
  claims: readonly { name: string; claim: StandingClaim }[];
}

/**
 * A payment as the visitor is about to sign it. Everything shown and signed
 * comes from here, never from the form, which may have changed since.
 */
export interface Review extends ClaimReading {
  readonly wallet: Wallet;
  readonly token: Token;
  readonly amount: bigint;
  readonly split: Split;
  readonly balance: bigint;
  /** The most the network can take, in stroops. */
  readonly fee: bigint;
}

type Reader = Pick<Escrow, "tokenBalance" | "ledgerTime" | "getClaim" | "fundFee">;

/** The amount asked for is more than the account has. */
export class InsufficientBalance extends UserError {
  override name = "InsufficientBalance";
}

/** Reads everything the visitor must know before paying. Fails rather than hide a claim. */
export async function prepareReview(escrow: Reader, order: Order): Promise<Review> {
  const { wallet, token, amount } = order;
  const packages = [...order.packages];
  const split = splitAmount(amount, packages, token);
  const [balance, reading] = await Promise.all([
    retry(() => escrow.tokenBalance(wallet.address, token.contractId)).catch(
      (error: unknown): never => {
        throw isMissingTrustline(error) ? new UserError(explainNoTrustline(token, wallet.kind)) : error;
      },
    ),
    readClaims(escrow, packages),
  ]);
  if (amount > balance) {
    throw new InsufficientBalance(
      `This account has ${formatAmount(balance, token)}. Enter a smaller amount or connect another account.`,
    );
  }
  const fee = await retry(() => escrow.fundFee(wallet.address, token.contractId, split.payments));
  return Object.freeze({ wallet, token, amount, split, balance, fee, ...reading });
}

/** Reads the claims that stand now for some packages. */
export async function readClaims(
  escrow: Pick<Reader, "ledgerTime" | "getClaim">,
  packages: readonly string[],
): Promise<ClaimReading> {
  const [now, claims] = await Promise.all([
    retry(() => escrow.ledgerTime()),
    mapLimited(packages, STELLAR_REQUESTS, async (name) => ({
      name,
      claim: await retry(() => escrow.getClaim(name)),
    })),
  ]);
  return { now, claims: claims.flatMap(({ name, claim }) => (claim ? [{ name, claim }] : [])) };
}

/**
 * Names the packages for which the visitor would now be told something else:
 * another claim stands, or the delay during which they can change their mind ended.
 */
export function findChangedClaims(before: ClaimReading, after: ClaimReading): string[] {
  const facts = ({ now, claims }: ClaimReading) =>
    new Map(
      claims.map(({ name, claim: { sequence, payout, releaseAt } }) => [
        name,
        JSON.stringify([sequence, payout, releaseAt, now < releaseAt]),
      ]),
    );
  const old = facts(before);
  const current = facts(after);
  return [...new Set([...old.keys(), ...current.keys()])].filter(
    (name) => old.get(name) !== current.get(name),
  );
}

/** Lets only the latest request answer: an older one, or one that was cancelled, is dropped. */
export class LatestRequest {
  #current = 0;

  /** Starts a request, which replaces any other. The result tells whether it is still wanted. */
  start(): () => boolean {
    const request = ++this.#current;
    return () => request === this.#current;
  }

  /** Drops the request under way, if any. */
  cancel(): void {
    this.#current++;
  }
}

/** The token contract's error 13, see docs/contract.md. */
function isMissingTrustline(error: unknown): boolean {
  return error instanceof UserError && /Error\(Contract, #13\)/.test(String(error.cause));
}

function explainNoTrustline({ symbol }: Token, kind: Wallet["kind"]): string {
  return kind === "throwaway"
    ? `The throwaway account only has XLM. Choose XLM, or connect a Varial account that holds testnet ${symbol}.`
    : `This account has no trustline for testnet ${symbol}, so it holds none. Choose XLM, or add ${symbol} in Varial and get some first.`;
}
