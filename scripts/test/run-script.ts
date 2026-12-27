import { execFile } from "node:child_process";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk/base";

/** How a script ended, and everything it printed. */
export interface Ending {
  code: number;
  output: string;
}

/**
 * Runs a script as `npm run` does, against a fake Stellar server. No other
 * variable of this computer reaches it, such as the identity of its user.
 *
 * @param variables - more variables, for fake-internet.ts.
 */
export function runAgainst(url: string, script: string, args: string[] = [], variables: Record<string, string> = {}): Promise<Ending> {
  const fakes = join(import.meta.dirname, "fake-internet.ts");
  const env = {
    PATH: process.env["PATH"],
    STELLAR_RPC_URL: url,
    STELLAR_SECRET_KEY: Keypair.random().secret(),
    ...variables,
  };
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--import", fakes, join(import.meta.dirname, "..", script), ...args],
      { env, timeout: 60_000 },
      (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code ?? -1) : 0, output: `${stdout}${stderr}` }),
    );
  });
}
