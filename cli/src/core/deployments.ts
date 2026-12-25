import deployments from "../../../contracts/deployments.json" with { type: "json" };

/** An escrow contract and the durations it was deployed with, in seconds. */
export interface Deployment {
  contractId: string;
  deployTransaction: string;
  /** The key claims are checked with at deployment: uncompressed P-256 point in hex. */
  registryPublicKey: string;
  claimDelay: number;
  refundPeriod: number;
  rotationDelay: number;
}

/** A token the apps pay with. */
export interface Token {
  symbol: string;
  contractId: string;
  decimals: number;
}

/** The only network Bumptip runs on. */
export const NETWORK = deployments.network;

/** Tokens looked for when money is counted or released. */
export const TOKENS: Token[] = deployments.tokens;

/** The token every account has, and the one network fees are paid in. */
export const XLM: Token = TOKENS.find(({ symbol }) => symbol === "XLM")!;

/** The contract that only accepts npm's real signatures. */
export const NPM_DEPLOYMENT: Deployment = deployments.contracts.npm;

/** TEST DATA: a contract that accepts signatures by a fake key anyone can use. */
export const TEST_DEPLOYMENT: Deployment = deployments.contracts.test;

/** A contract that only checks a P-256 signature: it accepts versions that are not claims. */
export const SIGNATURE_CHECK = deployments.signatureCheck;

/** Returns the public page of a transaction. */
export function transactionUrl(hash: string): string {
  return `${NETWORK.explorerUrl}/tx/${hash}`;
}

/** Returns the address that creates a testnet account and gives it play money. */
export function friendbotUrl(address: string): string {
  return `https://friendbot.stellar.org/?addr=${address}`;
}
