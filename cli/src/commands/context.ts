import type { Escrow } from "../core/escrow.ts";
import { parsePackageSpec, type PackageSpec } from "../core/package-spec.ts";
import { fetchPackage, type Package } from "../core/registry.ts";
import type { Signer } from "../core/signer.ts";
import { UsageError, UserError } from "../core/user-error.ts";
import type { Mode } from "../mode.ts";

/** What a command works with; tests replace the parts that reach the outside. */
export interface Context {
  mode: Mode;
  escrow: Pick<
    Escrow,
    "npmKey" | "getClaim" | "balance" | "claim" | "release" | "accountExists" | "ledgerTime"
  >;
  /** Only called when a transaction has to be signed. */
  loadSigner(): Promise<Signer>;
  print(line: string): void;
}

/**
 * Reads the package that a command was given, and its version if there is one.
 *
 * @throws UsageError if it is malformed.
 */
export function readSpec(argument: string): PackageSpec {
  const spec = parsePackageSpec(argument);
  if (!spec) {
    throw new UsageError("This is not a package. Write it as express, @babel/core or express@5.3.0.");
  }
  return spec;
}

/**
 * Looks up a package in the registry.
 *
 * @throws UserError if the registry does not know it.
 */
export async function requirePackage({ registry }: Mode, name: string): Promise<Package> {
  const found = await fetchPackage(registry, name);
  if (found) return found;
  throw new UserError(
    `${name} is not on ${registry.url}. Check its spelling; private packages cannot be used.`,
  );
}
