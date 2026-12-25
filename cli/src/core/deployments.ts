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
