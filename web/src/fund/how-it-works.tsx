import { CompleteClaimLink } from "../components/links.tsx";
import { inWords } from "../components/time.tsx";
import type { Mode } from "../mode.ts";

/** The idea in three steps, until the visitor starts. */
export function HowItWorks({ mode: { testData, deployment } }: { mode: Mode }) {
  return (
    <>
      <ol class="how">
        <li>Your money waits in a Stellar contract, under the name of each package.</li>
        <li>
          An author collects by publishing a version whose number is their Stellar address. The
          contract checks the npm registry's signature on it.
        </li>
        <li>
          After a public delay of {inWords(deployment.claimDelay)}, anyone can then send the money to
          that address. If nobody claims it, you can take it back after {inWords(deployment.refundPeriod)}.
        </li>
      </ol>
      {!testData && (
        <p class="secondary">
          Experimental: npm accepted and signed such a version of our own package, and the contract
          took the claim. No other package has been tried, and npm could change its rules.
        </p>
      )}
      <CompleteClaimLink />
    </>
  );
}
