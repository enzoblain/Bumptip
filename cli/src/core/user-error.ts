/** A failure the user can act on: its message says what happened and what to do. */
export class UserError extends Error {
  override name = "UserError";
}

/** An argument that is missing or malformed: nothing was attempted. */
export class UsageError extends UserError {
  override name = "UsageError";
}

/** The account cannot pay the amount asked for: a smaller one may pass. */
export class InsufficientBalance extends UserError {
  override name = "InsufficientBalance";
}

/** No answer came, so nothing is known to have changed: worth trying again. */
export class ConnectionError extends UserError {
  override name = "ConnectionError";
}

/** A transaction was sent but its result is unknown: it may have passed. */
export class UnconfirmedError extends UserError {
  override name = "UnconfirmedError";
  readonly hash: string;
  /** Unix time in seconds after which the network no longer takes it. */
  readonly validUntil: number;

  constructor(message: string, hash: string, validUntil: number) {
    super(message);
    this.hash = hash;
    this.validUntil = validUntil;
  }
}
