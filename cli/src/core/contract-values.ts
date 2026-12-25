/** What the escrow contract takes and returns, and its form on the network. See docs/contract.md. */
import { Address, nativeToScVal, type xdr } from "@stellar/stellar-sdk/base";
import type { Bytes } from "./bytes.ts";

/** A package's standing claim. */
export interface StandingClaim {
  sequence: number;
  payout: string;
  /** Unix time in seconds. */
  releaseAt: number;
}

/** What `claim` needs from a published version. */
export interface ClaimProof {
  package: string;
  version: string;
  integrity: string;
  signature: Bytes;
}

/** One line of a `fund` call, in the token's smallest unit. */
export interface Payment {
  package: string;
  amount: bigint;
}

/** What one payer has waiting for a package in a token. */
export interface Deposit {
  amount: bigint;
  /** Unix time in seconds of the payer's latest payment. */
  fundedAt: number;
}

/** A claim as the SDK decodes it. */
export interface RawClaim {
  sequence: bigint;
  payout: string;
  release_at: bigint;
}

/** A deposit as the SDK decodes it. */
export interface RawDeposit {
  amount: bigint;
  funded_at: bigint;
}

/** Converts a claim that the SDK decoded. */
export function readClaim({ sequence, payout, release_at }: RawClaim): StandingClaim {
  return { sequence: Number(sequence), payout, releaseAt: Number(release_at) };
}

/** Converts a deposit that the SDK decoded. */
export function readDeposit({ amount, funded_at }: RawDeposit): Deposit {
  return { amount, fundedAt: Number(funded_at) };
}

/** Writes a text argument, such as a package name. */
export function text(value: string): xdr.ScVal {
  return nativeToScVal(value, { type: "string" });
}

/** Writes the address of an account or of a contract. */
export function address(value: string): xdr.ScVal {
  return new Address(value).toScVal();
}

/** Writes the arguments of `fund`. */
export function fundArguments(payer: string, token: string, payments: Payment[]): xdr.ScVal[] {
  return [
    address(payer),
    address(token),
    nativeToScVal(
      payments.map(({ package: name, amount }) => ({ package: name, amount })),
      { type: { package: ["symbol", "string"], amount: ["symbol", "i128"] } },
    ),
  ];
}

/** Writes the arguments of `claim`. */
export function claimArguments(proof: ClaimProof): xdr.ScVal[] {
  return [
    text(proof.package),
    text(proof.version),
    text(proof.integrity),
    nativeToScVal(proof.signature),
  ];
}
