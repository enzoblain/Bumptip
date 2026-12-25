/** A failure the user can act on: its message says what happened and what to do. */
export class UserError extends Error {
  override name = "UserError";
}

/** An argument that is missing or malformed: nothing was attempted. */
export class UsageError extends UserError {
  override name = "UsageError";
}
