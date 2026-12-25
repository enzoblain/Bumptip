/** A failure the user can act on: its message says what happened and what to do. */
export class UserError extends Error {
  override name = "UserError";
}
