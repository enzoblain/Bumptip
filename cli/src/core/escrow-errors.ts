import { UserError } from "./user-error.ts";

/** What each contract error means for the user, and what they can do. Codes: docs/contract.md. */
const ESCROW_ERRORS: Record<number, string> = {
  8801: "A duration given at deployment is out of bounds. Use the bounds in docs/contract.md.",
  8802: "The npm key is not an uncompressed P-256 point. Take it from contracts/npm-signature.json.",
  8803: "The contract refuses this package name. Check its spelling on npmjs.com.",
  8804: "This version is not a claim. Publish one named 0.0.0-stellar.<n>.<your G address>: `bumptip claim <package> --to <address>` prepares it.",
  8805: "The version has no SHA-512 integrity. Publish the claim again with a recent npm and a larger number.",
  8806: "There is no payment to make. Add at least one package.",
  8807: "An amount is zero or negative. Enter a positive amount for each package.",
  8808: "The contract already has a claim with this number or a larger one. To replace it, publish a claim with a larger number: `bumptip claim <package> --to <address>` finds it.",
  8809: "Nobody has claimed this package yet. Its author can start with `bumptip claim <package> --to <address>`.",
  8810: "The public delay is not over yet. Run the same command again once it is.",
  8811: "Nothing waits for this package in this token: it was already released or refunded, or nobody paid.",
  8812: "This account has nothing waiting for this package: it never paid, or the money was refunded or released.",
  8813: "This payment cannot be taken back now. It can be during a claim's delay, or once the refund period is over.",
};

/** Errors of Stellar's own token contract. */
const TOKEN_ERRORS: Record<number, string> = {
  6: "The account that must send or receive the money does not exist on this network. Create it, then try again.",
  10: "The balance is too low. Add money to the paying account, then try again.",
  11: "The token's issuer has frozen an account. Ask the issuer, or use another account.",
  13: "The receiving account does not accept this token yet. Its owner must add a trustline for it, then try again.",
};

/** Turns the text of a contract failure into a message that says what to do. */
export function explainEscrowError(failure: string): UserError {
  const cause = { cause: failure };
  // The first error is the one the caller got; the event log repeats inner ones after it.
  const [, type, detail] = /Error\((\w+), #?(\w+)\)/.exec(failure) ?? [];
  if (type === "Contract") {
    const code = Number(detail);
    const message = ESCROW_ERRORS[code] ?? TOKEN_ERRORS[code];
    return new UserError(
      message
        ? `${message} (contract error ${code})`
        : `The token refused the operation with its own error ${code}. Look it up in the token's documentation.`,
      cause,
    );
  }
  if (type === "Crypto") {
    return new UserError(
      "The contract refused the signature: it was not made by the npm key it trusts, for exactly this package, version and integrity. Check the version with `bumptip verify`.",
      cause,
    );
  }
  return new UserError(
    `The contract stopped the call${type ? ` (${type}, ${detail})` : ""}. Try again; if it persists, check the package with \`bumptip verify\`.`,
    cause,
  );
}
