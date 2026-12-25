import type { Token } from "../../../cli/src/core/deployments.ts";
import { formatAmount } from "../../../cli/src/core/format.ts";
import type { Split } from "../payment.ts";

/** Says who gets the units that do not divide, if there are any. */
export function Rounding({ split: { roundedUp }, token }: { split: Split; token: Token }) {
  if (roundedUp === 0) return null;
  return (
    <p class="secondary">
      The amount does not divide exactly, so the first {roundedUp === 1 ? "package gets" : `${roundedUp} packages get`}{" "}
      {formatAmount(1n, token)} more{roundedUp === 1 ? "" : " each"}. The total is exact.
    </p>
  );
}

/** Writes a number of packages, such as `1 package`. */
export function countPackages(count: number): string {
  return `${count} package${count === 1 ? "" : "s"}`;
}
