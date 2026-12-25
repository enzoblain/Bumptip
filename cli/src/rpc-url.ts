import { NETWORK } from "./core/deployments.ts";
import { UserError } from "./core/user-error.ts";

/** Finds the testnet server to use: `STELLAR_RPC_URL`, or the default one. */
export function readRpcUrl(env: NodeJS.ProcessEnv): string {
  const { STELLAR_RPC_URL: url, STELLAR_NETWORK_PASSPHRASE: passphrase } = env;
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
