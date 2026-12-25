#!/usr/bin/env node
/**
 * The `bumptip` command. Exits with 0 when the command did what was asked,
 * 1 when a check failed or something is still missing, 2 when an argument is
 * missing or malformed.
 */
import { parseArgs } from "node:util";
import { claim, release, verify, type Context } from "./commands.ts";
import { NETWORK } from "./core/deployments.ts";
import { Escrow } from "./core/escrow.ts";
import { UsageError, UserError } from "./core/user-error.ts";
import { REAL, TEST } from "./mode.ts";
import { loadSigner } from "./signer.ts";

const HELP = `Collect the money that waits for an npm package, on Stellar testnet.

Usage:
  bumptip verify <package[@version]>     Check a version's npm signature, contents and claim
  bumptip claim <package> --to <G...>    Prepare the version that claims the package's money
  bumptip claim <package[@version]>      Submit the published claim and start the public delay
  bumptip release <package>              Send the money to the author, once the delay is over

Options:
  --test-data   Use the fake local registry and the test contract instead of npm
  -h, --help    Show this help

Environment:
  STELLAR_IDENTITY     Identity of the stellar CLI that signs transactions
  STELLAR_SECRET_KEY   Or a testnet secret key. Never give a key as an argument
  STELLAR_RPC_URL      Another testnet server (default: ${NETWORK.rpcUrl})

bumptip never publishes anything on npm.`;

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        to: { type: "string" },
        "test-data": { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch {
    // The parser's own message repeats the argument, which could be a secret.
    return misuse("Unknown option, or option without its value.");
  }
  const { values, positionals } = parsed;
  const [command, argument, ...rest] = positionals;
  if (values.help || command === undefined) {
    console.log(HELP);
    return values.help ? 0 : 2;
  }
  if (!["verify", "claim", "release"].includes(command)) return misuse("Unknown command.");
  if (argument === undefined || rest.length > 0) return misuse(`${command} takes one package.`);
  if (values.to !== undefined && command !== "claim") return misuse("--to only goes with claim.");

  const mode = values["test-data"] ? TEST : REAL;
  if (mode.warning) console.log(`${mode.warning}\n`);
  try {
    const context: Context = {
      mode,
      escrow: new Escrow(mode.deployment.contractId, readRpcUrl()),
      loadSigner: () => loadSigner(process.env),
      print: (line) => console.log(line),
    };
    if (command === "verify") return (await verify(context, argument)) ? 0 : 1;
    if (command === "release") return (await release(context, argument)) ? 0 : 1;
    await claim(context, argument, values.to);
    return 0;
  } catch (error) {
    console.error(
      error instanceof UserError
        ? `Error: ${error.message}`
        : `Unexpected error: ${error instanceof Error ? error.message : "unknown"}`,
    );
    return error instanceof UsageError ? 2 : 1;
  } finally {
    if (mode.warning) console.log(`\n${mode.warning}`);
  }
}

function readRpcUrl(): string {
  const { STELLAR_RPC_URL: url, STELLAR_NETWORK_PASSPHRASE: passphrase } = process.env;
  if (passphrase && passphrase !== NETWORK.passphrase) {
    throw new UserError(
      `STELLAR_NETWORK_PASSPHRASE is not testnet's. Bumptip only runs on testnet: unset it or set it to "${NETWORK.passphrase}".`,
    );
  }
  if (!url) return NETWORK.rpcUrl;
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    throw new UserError("STELLAR_RPC_URL is not a web address. Unset it to use the default server.");
  }
  return url;
}

function misuse(message: string): number {
  console.error(`Error: ${message}\n\n${HELP}`);
  return 2;
}

process.exitCode = await main();
