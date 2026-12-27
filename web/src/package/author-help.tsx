import { MAX_CLAIM_STEP } from "../../../cli/src/core/claim-rule.ts";
import { bumptipCommand } from "../../../cli/src/core/format.ts";
import { Command } from "../components/command.tsx";
import { ExternalLink, TakeBackLink } from "../components/links.tsx";
import type { Mode } from "../mode.ts";

/** Tells the author how to collect with the command line tool. */
export function AuthorHelp({ name, mode: { testData } }: { name: string; mode: Mode }) {
  return (
    <section aria-labelledby="author-title">
      <h2 id="author-title">Are you the author?</h2>
      <p>
        Collect with the command line tool, from a{" "}
        <ExternalLink href="https://github.com/enzoblain/Bumptip#getting-started">
          copy of the repository
        </ExternalLink>
        . It prepares the version to publish and never publishes anything itself.
      </p>
      <ol>
        <li>
          Prepare the version that holds your address, then publish it as the tool explains:
          <Command text={bumptipCommand("claim", name, " --to <your G address>", testData)} />
        </li>
        <li>
          Submit it, which starts the public delay. If the published claims pay different
          addresses, the tool lists them and you choose:
          <Command text={bumptipCommand("claim", name, "", testData)} />
        </li>
      </ol>
      <p>
        The tool picks the number: the contract takes a first claim up to {MAX_CLAIM_STEP}, then at
        most {MAX_CLAIM_STEP} above the claim that stands. If someone else claimed your package,{" "}
        <TakeBackLink />.
      </p>
      {!testData && (
        <p class="secondary">
          npm accepted and signed such a version of our own package, the only one tried so far.
        </p>
      )}
    </section>
  );
}
