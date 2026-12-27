import { transactionUrl } from "../core/deployments.ts";
import { formatAmount } from "../core/format.ts";
import { UnconfirmedError, UsageError, UserError } from "../core/user-error.ts";
import { readSpec, type Context } from "./context.ts";
import { printStanding, readBalances } from "./standing-claim.ts";

/**
 * Sends the money that waits for a package to its claimed address, once the delay is over.
 *
 * @returns whether nothing is left to send: false during the delay, when a token could not be sent, or when it is not known whether it was.
 */
export async function release(context: Context, argument: string): Promise<boolean> {
  const { mode, escrow, print } = context;
  const { name, version } = readSpec(argument);
  if (version !== null) throw new UsageError("Give the package without a version.");
  const standing = await escrow.getClaim(name);
  if (!standing) {
    throw new UserError(
      `Nobody has claimed ${name} yet. Its author can start with \`${mode.command("claim", name, " --to <address>")}\`.`,
    );
  }
  if (!(await printStanding(context, name, standing))) return false;

  const waiting = (await readBalances(context, name)).filter(({ amount }) => amount > 0n);
  if (waiting.length === 0) return true;
  const signer = await context.loadSigner();
  let complete = true;
  // One transaction per token: an account that refuses one can still get the others.
  for (const { token } of waiting) {
    try {
      const { hash, value } = await escrow.release(signer, name, token.contractId);
      print(`Sent ${formatAmount(value, token)} to ${standing.payout}`);
      print(`  ${transactionUrl(hash)}`);
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      if (error instanceof UnconfirmedError) {
        // It may have passed: only its own message says so, and nothing else is sent before someone looks.
        print(error.message);
        return false;
      }
      complete = false;
      print(`Could not send the ${token.symbol}: ${error.message}`);
    }
  }
  return complete;
}
