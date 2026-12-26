import { UserError } from "../../cli/src/core/user-error.ts";

/** Turns any failure into a sentence for the visitor. */
export function explain(error: unknown): string {
  if (error instanceof UserError) return error.message;
  console.error(error);
  return "Something unexpected stopped this page. Reload it and try again.";
}
