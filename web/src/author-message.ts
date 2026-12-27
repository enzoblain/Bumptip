import { formatRoute } from "./route.ts";

/** Where the app is published: a message copied from a local copy must lead there too. */
const LIVE_SITE = "https://enzoblain.github.io/Bumptip/";
const HOW_TO_COLLECT =
  "https://github.com/enzoblain/Bumptip/blob/main/docs/cli.md#claim-the-money-of-your-package";

/**
 * Writes what a person can send to the author of a package that money waits for.
 *
 * It must not look like a scam: it presses nobody, asks for nothing, and gives
 * no command to run.
 *
 * @param amounts - what waits, one text for each token, such as `10 XLM` or `at least 10 XLM`.
 * @param refundAfter - how long after a payment it can be taken back without a claim, such as `180 days`.
 */
export function writeAuthorMessage(name: string, amounts: readonly string[], refundAfter: string): string {
  const page = LIVE_SITE + formatRoute({ testData: false, page: "package", name });
  // Between backticks: on GitHub, a bare `@scope/name` would notify whoever has this name.
  return `Hello,

The npm package \`${name}\` has ${amounts.join(" and ")} waiting on Bumptip, an open source hackathon project to pay npm packages whose authors have not signed up.

This is Stellar TESTNET play money: it has no value.

The package's page: ${page}
How to collect: ${HOW_TO_COLLECT}

Nobody has to sign up. Whoever can publish the package collects by publishing an extra version, whose number holds their Stellar address, then submitting it to the contract. This starts a public delay, during which payers can still take their money back; after it, the money can be sent to that address. npm accepted and signed such a version of this project's own package, the only one tried so far.

You can ignore this message: if nobody claims the package, payers can take their money back ${refundAfter} after their latest payment.`;
}
