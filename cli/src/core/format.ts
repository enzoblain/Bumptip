import type { Token } from "./deployments.ts";

/** Writes an amount given in a token's smallest unit, such as `4.5 USDC`. */
export function formatAmount(amount: bigint, { symbol, decimals }: Token): string {
  const digits = amount.toString().padStart(decimals + 1, "0");
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return `${digits.slice(0, -decimals)}${fraction && `.${fraction}`} ${symbol}`;
}

/** Quotes a shell argument when it needs it: old package names can hold `'`, `(` or `!`. */
export function quote(argument: string): string {
  return /^[\w@%+=:,./-]+$/.test(argument) ? argument : `'${argument.replaceAll("'", "'\\''")}'`;
}

/**
 * Writes the `bumptip` command to run from a clone.
 *
 * @param spec - a package, or a package and a version.
 * @param rest - options, written as they are.
 */
export function bumptipCommand(
  action: string,
  spec: string,
  rest = "",
  testData = false,
): string {
  const options = `${rest}${testData ? " --test-data" : ""}`;
  // `--no`: without the local install, npx would offer whatever package has this name on npm.
  const command = `npx --no bumptip ${action}`;
  // Some packages start with `-`: after `--`, the name is not taken for an option.
  return spec.startsWith("-")
    ? `${command}${options} -- ${quote(spec)}`
    : `${command} ${quote(spec)}${options}`;
}

/** Writes a Unix time in seconds, such as `2026-12-29 20:00:00 UTC`. */
export function formatTime(seconds: number): string {
  return new Date(seconds * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC");
}

/** Writes a duration with its two largest units, such as `6 d 23 h`. */
export function formatDuration(seconds: number): string {
  const parts = [
    [Math.floor(seconds / 86_400), "d"],
    [Math.floor(seconds / 3600) % 24, "h"],
    [Math.floor(seconds / 60) % 60, "min"],
    [seconds % 60, "s"],
  ] as const;
  const first = parts.findIndex(([value]) => value > 0);
  if (first === -1) return "0 s";
  return parts
    .slice(first, first + 2)
    .filter(([value]) => value > 0)
    .map(([value, unit]) => `${value} ${unit}`)
    .join(" ");
}
