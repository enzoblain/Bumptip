import { execFile } from "node:child_process";
import { Keypair, StrKey, TransactionBuilder } from "@stellar/stellar-sdk/base";
import { NETWORK } from "./core/deployments.ts";
import type { Signer } from "./core/escrow.ts";
import { UserError } from "./core/user-error.ts";

/**
 * Finds the account that signs, from `STELLAR_SECRET_KEY` or from the identity
 * of the stellar CLI named by `STELLAR_IDENTITY`.
 *
 * Neither value is ever repeated in a message: one is a secret, and a secret
 * could be pasted in the other by mistake.
 */
export async function loadSigner(env: NodeJS.ProcessEnv): Promise<Signer> {
  const { STELLAR_SECRET_KEY: secret, STELLAR_IDENTITY: identity } = env;
  if (secret && identity) {
    throw new UserError("STELLAR_SECRET_KEY and STELLAR_IDENTITY are both set. Unset one of them.");
  }
  if (secret) return secretKeySigner(secret);
  if (identity) return identitySigner(identity);
  throw new UserError(
    [
      "This step sends a transaction, so it needs a testnet account to sign it. Any account works: it only pays the network fee.",
      "  With the stellar CLI: stellar keys generate my-testnet-key --network testnet --fund",
      "  Then:                 export STELLAR_IDENTITY=my-testnet-key",
      "Or put a testnet secret key in the STELLAR_SECRET_KEY environment variable.",
    ].join("\n"),
  );
}

function secretKeySigner(secret: string): Signer {
  if (!StrKey.isValidEd25519SecretSeed(secret)) {
    throw new UserError("STELLAR_SECRET_KEY is not a Stellar secret key: it starts with S and has 56 characters.");
  }
  return keypairSigner(Keypair.fromSecret(secret));
}

/** Signs with a key held in memory. */
export function keypairSigner(keypair: Keypair): Signer {
  return {
    address: keypair.publicKey(),
    async sign(envelope) {
      const transaction = TransactionBuilder.fromXDR(envelope, NETWORK.passphrase);
      transaction.sign(keypair);
      return transaction.toXDR();
    },
  };
}

/** Leaves the key to the stellar CLI, which may hold it in the system's secure store. */
async function identitySigner(identity: string): Promise<Signer> {
  // The name goes on a command line, which other programs can read.
  if (!/^[A-Za-z0-9][\w-]{0,49}$/.test(identity) || StrKey.isValidEd25519SecretSeed(identity)) {
    throw new UserError(
      "STELLAR_IDENTITY is not the name of a stellar CLI identity. List them with `stellar keys ls`.",
    );
  }
  return {
    address: await runStellar(["keys", "address", identity]),
    sign: (envelope) =>
      runStellar(
        [
          ...["tx", "sign", "--quiet", "--sign-with-key", identity],
          ...["--rpc-url", NETWORK.rpcUrl, "--network-passphrase", NETWORK.passphrase],
        ],
        envelope,
      ),
  };
}

function runStellar(args: string[], input = ""): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile("stellar", args, (error, stdout) => {
      if (!error) return resolve(stdout.trim());
      reject(
        new UserError(
          error.code === "ENOENT"
            ? "STELLAR_IDENTITY needs the stellar CLI, which is not installed: https://developers.stellar.org/docs/tools/cli"
            : "The stellar CLI could not use the identity in STELLAR_IDENTITY. List yours with `stellar keys ls`.",
        ),
      );
    });
    // The process may stop before it reads its input: `execFile` reports why.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}
