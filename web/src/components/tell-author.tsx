import type { Deployment } from "../../../cli/src/core/deployments.ts";
import { writeAuthorMessage } from "../author-message.ts";
import { CopyButton } from "./copy-button.tsx";
import { ExternalLink } from "./links.tsx";
import { inWords } from "./time.tsx";

/** A message for the author of a package that money waits for. The visitor sends it: the app never does. */
export function TellAuthor({
  name,
  amounts,
  authorPage,
  deployment,
}: {
  name: string;
  /** What waits, one text for each token. */
  amounts: readonly string[];
  /** A link that was checked, or null when npm gives none. */
  authorPage: string | null;
  deployment: Deployment;
}) {
  const message = writeAuthorMessage(name, amounts, inWords(deployment.refundPeriod));
  return (
    <section aria-labelledby="tell-title">
      <h2 id="tell-title">Tell the author</h2>
      <p>
        Bumptip contacts nobody. You can send this message yourself, once, if nobody has told them
        yet.
      </p>
      <p class="message">{message}</p>
      <div class="actions start">
        {/* A new text is not copied yet. */}
        <CopyButton key={message} text={message} label="Copy message" />
      </div>
      {authorPage && (
        <p>
          Where to find the author, according to the package on npm:{" "}
          <ExternalLink href={authorPage}>{authorPage.replace("https://", "")}</ExternalLink>
        </p>
      )}
    </section>
  );
}
