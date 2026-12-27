import type { ComponentChildren } from "preact";
import { NETWORK, transactionUrl } from "../../../cli/src/core/deployments.ts";
import { COMPLETE_CLAIM } from "../recorded.ts";
import { formatRoute } from "../route.ts";

/** A link that leaves the app. */
export function ExternalLink({
  href,
  standalone = false,
  children,
}: {
  href: string;
  /** For a link alone on its line, which needs a full-size touch target. */
  standalone?: boolean;
  children: ComponentChildren;
}) {
  return (
    <a href={href} class={standalone ? "standalone" : undefined} target="_blank" rel="noreferrer">
      {children}
      <span class="visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}

/** A link to a transaction in the explorer. */
export function TransactionLink({ hash, children }: { hash: string; children?: ComponentChildren }) {
  return <ExternalLink href={transactionUrl(hash)}>{children ?? "View transaction"}</ExternalLink>;
}

/** A whole Stellar address: people must be able to compare every character. */
export function FullAddress({ address }: { address: string }) {
  return (
    <ExternalLink href={`${NETWORK.explorerUrl}/account/${address}`}>
      <code>{address}</code>
    </ExternalLink>
  );
}

/** A link to what an owner does when someone else claimed their package. */
export function TakeBackLink() {
  return (
    <ExternalLink href="https://github.com/enzoblain/Bumptip/blob/main/docs/contract.md#take-a-claim-back">
      take the claim back
    </ExternalLink>
  );
}

/** Shortens an address where it only serves as a reminder. */
export function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** Our own package on npm, the first with a real claim. */
const REAL_CLAIM = "bumptip-claim-version";

/** Shows a visitor how a payment ends, long before a real claim gets there, then a real claim. */
export function CompleteClaimLink() {
  const example = formatRoute({ testData: true, page: "package", name: COMPLETE_CLAIM });
  const real = formatRoute({ testData: false, page: "package", name: REAL_CLAIM });
  return (
    <>
      <p>
        <a class="standalone" href={example}>See how it ends: a complete claim, made with test data</a>
      </p>
      <p>
        <a class="standalone" href={real}>See a real claim, signed by npm: our own package</a>
      </p>
    </>
  );
}
