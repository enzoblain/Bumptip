import { formatAmount } from "../../cli/src/core/format.ts";
import { ExternalLink } from "./components/links.tsx";
import { LoadError } from "./components/loading.tsx";
import { Notice } from "./components/notice.tsx";
import { TellAuthor } from "./components/tell-author.tsx";
import type { Mode } from "./mode.ts";
import { Activity } from "./package/activity.tsx";
import { AuthorHelp } from "./package/author-help.tsx";
import { Claim } from "./package/claim.tsx";
import { Money } from "./package/money.tsx";
import { Refunds } from "./package/refunds.tsx";
import { Release } from "./package/release.tsx";
import { usePackage } from "./package/use-package.ts";
import { findRecording } from "./recorded.ts";
import { formatRoute } from "./route.ts";
import { useWallet } from "./wallet-context.ts";

/** Shows a package's money, its claim, and what the visitor can do about them. */
export function PackagePage({ mode, name }: { mode: Mode; name: string }) {
  const { deployment, testData } = mode;
  const { wallet } = useWallet();
  const { state, history, published, publishedClaim, otherClaim, waiting, now, reload } =
    usePackage(mode, name);
  const claim = state.data?.claim ?? null;
  const recording = findRecording(deployment.contractId, name);
  return (
    <>
      <div class="title-row">
        <h1>
          {testData && "Test data: "}
          <code>{name}</code>
        </h1>
        <button type="button" aria-busy={state.loading} onClick={reload}>
          {state.loading && state.data ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {!testData && published.data && (
        <p>
          <ExternalLink standalone href={`https://www.npmjs.com/package/${name}`}>View on npm</ExternalLink>
        </p>
      )}
      {published.data === null && (
        <Notice tone="warning" title="npm has no public package with this name">
          <p>
            It may be private, removed or misspelled. Do not pay it: nobody could claim the money.{" "}
            <a href={formatRoute({ testData, page: "find" })}>Find another package</a>
          </p>
        </Notice>
      )}
      {published.error && <LoadError title="npm could not be read" source={published} />}
      {!published.error && publishedClaim.error && (
        <LoadError title="The claims published on npm could not be read" source={publishedClaim} />
      )}

      <Money
        name={name}
        testData={testData}
        state={state}
        waiting={waiting}
        payable={Boolean(published.data) && !recording}
      />
      {state.data && (
        <>
          <Claim
            name={name}
            mode={mode}
            claim={claim}
            otherClaim={otherClaim}
            waiting={waiting.length > 0}
            now={now}
            history={history}
            recording={recording}
          />
          {/* An author who published a claim knows already: the message waits for npm's answer. */}
          {!testData && published.data && !claim && publishedClaim.data === null && waiting.length > 0 && (
            <TellAuthor
              name={name}
              amounts={waiting.map(({ amount, token }) => formatAmount(amount, token))}
              authorPage={published.data.authorPage}
              deployment={deployment}
            />
          )}
          {claim && now >= claim.releaseAt && (
            <Release name={name} mode={mode} waiting={waiting} claim={claim} onDone={reload} />
          )}
          <Refunds
            key={wallet?.address}
            name={name}
            mode={mode}
            read={state.data}
            now={now}
            onDone={reload}
          />
          {!recording && <AuthorHelp name={name} mode={mode} />}
          <Activity history={history} recording={recording} />
        </>
      )}
    </>
  );
}
