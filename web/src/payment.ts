import type { Payment } from "../../cli/src/core/contract-values.ts";
import type { Token } from "../../cli/src/core/deployments.ts";
import { MAX_PAYMENTS } from "../../cli/src/core/escrow.ts";
import { formatAmount } from "../../cli/src/core/format.ts";
import { UserError } from "../../cli/src/core/user-error.ts";
import type { Skipped } from "./package-json.ts";

/** Stellar assets hold their amounts in 64 bits. */
const MAX_AMOUNT = 2n ** 63n - 1n;

/** The least XLM that opens a Stellar account: two base reserves, set by the network. */
const NEW_ACCOUNT_MINIMUM = 1_0000000n;

/** What npm answered about a package. */
export type Availability = "public" | "not-public" | "unchecked";

/** Who gets money, and who does not. */
export interface Selection {
  paid: string[];
  skipped: Skipped[];
}

/** An amount divided between packages. */
export interface Split {
  payments: Payment[];
  /** How many packages, from the first, get one unit more so that nothing is lost. */
  roundedUp: number;
}

/**
 * Chooses the packages of one payment: the first public ones that the visitor
 * did not leave out, up to the contract's limit.
 */
export function selectPackages(
  names: string[],
  availability: ReadonlyMap<string, Availability>,
  leftOut: ReadonlySet<string>,
): Selection {
  const selection: Selection = { paid: [], skipped: [] };
  for (const name of names) {
    const answer = availability.get(name);
    if (leftOut.has(name)) selection.skipped.push({ name, reason: "left-out" });
    // Past the limit, npm may not have been asked: the limit is then the reason.
    else if (selection.paid.length === MAX_PAYMENTS) {
      selection.skipped.push({ name, reason: answer === "not-public" ? answer : "over-limit" });
    } else if (answer === "public") selection.paid.push(name);
    else selection.skipped.push({ name, reason: answer ?? "not-asked" });
  }
  return selection;
}

/**
 * Reads an amount typed by a person into the token's smallest unit, exactly.
 *
 * @throws UserError if it is not a positive amount the token can hold.
 */
export function parseAmount(text: string, { symbol, decimals }: Token): bigint {
  const [, whole, fraction = ""] = /^(\d*)(?:\.(\d*))?$/.exec(text.trim()) ?? [];
  if (whole === undefined || whole + fraction === "") {
    throw new UserError(`Enter an amount in ${symbol} such as 10 or 2.5, with a dot for decimals.`);
  }
  if (fraction.length > decimals) {
    throw new UserError(`${symbol} has ${decimals} decimals at most. Shorten the amount.`);
  }
  const amount = BigInt(whole + fraction.padEnd(decimals, "0"));
  if (amount === 0n) throw new UserError("Enter an amount above zero.");
  if (amount > MAX_AMOUNT) throw new UserError(`This is more ${symbol} than can exist. Enter a smaller amount.`);
  return amount;
}

/** Whether a share is too small to be sent, alone, to an address without a Stellar account. */
export function isUnderNewAccountMinimum({ payments }: Split): boolean {
  return payments.some(({ amount }) => amount < NEW_ACCOUNT_MINIMUM);
}

/**
 * Divides an amount equally. The units that do not divide go to the first
 * packages, one each, so that the parts always add up to the amount.
 *
 * @throws UserError if a package would get nothing.
 */
export function splitAmount(amount: bigint, packages: string[], token: Token): Split {
  const count = BigInt(packages.length);
  if (count === 0n) throw new UserError("There is no package to pay. Keep at least one.");
  if (amount < count) {
    throw new UserError(
      `This is too little for ${packages.length} packages. Enter ${formatAmount(count, token)} or more.`,
    );
  }
  const share = amount / count;
  const roundedUp = Number(amount % count);
  return {
    payments: packages.map((name, index) => ({
      package: name,
      amount: index < roundedUp ? share + 1n : share,
    })),
    roundedUp,
  };
}
