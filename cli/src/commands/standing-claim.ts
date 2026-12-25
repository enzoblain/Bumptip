import type { StandingClaim } from "../core/contract-values.ts";
import { TOKENS } from "../core/deployments.ts";
import { formatAmount, formatDuration, formatTime } from "../core/format.ts";
import type { Context } from "./context.ts";

const TOKEN_SYMBOLS = TOKENS.map(({ symbol }) => symbol);

/** Shows a claim and what waits for it. Returns whether its delay is over, by the network's time. */
export async function printStanding(
  context: Context,
  name: string,
  { sequence, payout, releaseAt }: StandingClaim,
): Promise<boolean> {
  const { mode, escrow, print } = context;
  const amounts = (await readBalances(context, name))
    .filter(({ amount }) => amount > 0n)
    .map(({ amount, token }) => formatAmount(amount, token));
  const remaining = releaseAt - (await escrow.ledgerTime());
  print(`  Claim    ${sequence}, pays ${payout}`);
  print(`  Waiting  ${amounts.join(", ") || "nothing"} (only ${TOKEN_SYMBOLS.join(" and ")} are checked)`);
  print(
    remaining > 0
      ? `  Delay    ends ${formatTime(releaseAt)}, in ${formatDuration(remaining)}. Payers can take their money back until then`
      : `  Delay    over since ${formatTime(releaseAt)}`,
  );
  print("");
  if (remaining > 0) print(`After the delay, anyone can send the money: \`${mode.command("release", name)}\``);
  else if (amounts.length > 0) print(`Anyone can send the money now: \`${mode.command("release", name)}\``);
  else print(`There is no ${TOKEN_SYMBOLS.join(" or ")} to send. Later payments will follow this claim.`);
  return remaining <= 0;
}

/** Reads what waits for a package in each token that is looked for. */
export function readBalances({ escrow }: Context, name: string) {
  return Promise.all(
    TOKENS.map(async (token) => ({ token, amount: await escrow.balance(name, token.contractId) })),
  );
}
