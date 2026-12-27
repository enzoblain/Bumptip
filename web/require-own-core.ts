import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/**
 * A git worktree inside another checkout, where `npm ci` was not run, finds
 * the packages of that checkout: the app would use another branch's payment code.
 */
const found = realpathSync(createRequire(import.meta.url).resolve("bumptip/core/transactions.ts"));
const own = realpathSync(fileURLToPath(new URL("../cli/src/core/transactions.ts", import.meta.url)));
if (found !== own) {
  throw new Error(`\`bumptip/core\` comes from another checkout: ${found}. Run \`npm ci\` at the root of this one.`);
}
