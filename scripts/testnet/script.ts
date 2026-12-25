import { transactionUrl } from "../../cli/src/core/deployments.ts";
import { UserError } from "../../cli/src/core/user-error.ts";
import { readRpcUrl } from "../../cli/src/rpc-url.ts";

/**
 * Runs a script on the testnet server the environment names. A failure ends
 * it with 1 and a message that lists what was sent before: it stays on testnet.
 *
 * @param main - is given the server's address, and a list to add the hash of each transaction to.
 */
export async function runScript(
  main: (rpcUrl: string, sent: string[]) => Promise<void>,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const sent: string[] = [];
  try {
    await main(readRpcUrl(env), sent);
  } catch (error) {
    const reason = error instanceof UserError ? error.message : `Unexpected error: ${(error as Error).message}`;
    console.error(`\nStopped: ${reason}`);
    if (sent.length > 0) {
      console.error("Sent before that, with a known result:");
      for (const hash of sent) console.error(`  ${transactionUrl(hash)}`);
    }
    process.exitCode = 1;
  }
}
