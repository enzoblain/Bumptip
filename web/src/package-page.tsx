import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { TOKENS, type Token } from "../../cli/src/core/deployments.ts";
import type { Deposit, StandingClaim } from "../../cli/src/core/contract-values.ts";
import type { History, PackageEvent } from "../../cli/src/core/history.ts";
import { bumptipCommand, formatAmount, formatDuration } from "../../cli/src/core/format.ts";
import { retry } from "../../cli/src/core/retry.ts";
import { isSignedWith } from "../../cli/src/core/signature.ts";
import {
  describeClaim,
  describeRefund,
  isUnsubmitted,
  type StepState,
  type Timeline,
} from "./claim-status.ts";
import { Command } from "./components/command.tsx";
import { ExternalLink, FullAddress, shortAddress, TransactionLink } from "./components/links.tsx";
import { LoadError, Skeleton } from "./components/loading.tsx";
import { Notice } from "./components/notice.tsx";
import { inWords, Time } from "./components/time.tsx";
import { TransactionProgress } from "./components/transaction-progress.tsx";
import { WalletPanel } from "./components/wallet-panel.tsx";
import { useLedgerClock, useLoad, useTransaction, useWallet, type Loaded } from "./hooks.ts";
import type { Mode } from "./mode.ts";
import { findMissing, findRecording, type Recording } from "./recorded.ts";
import { formatRoute } from "./route.ts";

const MAX_LISTED_EVENTS = 20;
const STATE_NAMES: Record<StepState, string> = {
  done: "Done",
  current: "Now",
  upcoming: "Later",
};

interface PackageState {
  claim: StandingClaim | null;
  balances: { token: Token; amount: bigint }[];
  now: number;
}

/** Shows a package's money, its claim, and what the visitor can do about them. */
export function PackagePage({ mode, name }: { mode: Mode; name: string }) {
  const { escrow, deployment, testData } = mode;
  const { wallet } = useWallet();
  const state = useLoad<PackageState>(async () => {
    const [claim, now, ...amounts] = await Promise.all([
      retry(() => escrow.getClaim(name)),
      retry(() => escrow.ledgerTime()),
      ...TOKENS.map(({ contractId }) => retry(() => escrow.balance(name, contractId))),
    ]);
    return { claim, now, balances: TOKENS.map((token, index) => ({ token, amount: amounts[index]! })) };
  }, []);
  const history = useLoad(() => retry(() => escrow.history(name)), []);
  const published = useLoad(() => retry(() => mode.isPublic(name)), []);
  const publishedClaim = useLoad(async () => {
    const found = await retry(() => mode.findClaim(name));
    if (!found) return null;
    // Checked with the contract's key: npm's own list cannot be read from a browser.
    const key = new Uint8Array(await retry(() => escrow.npmKey()));
    return { ...found.claim, signed: await isSignedWith(found.manifest, key) };
  }, []);

  const { claim, balances = [] } = state.data ?? {};
  const waiting = balances.filter(({ amount }) => amount > 0n);
  const releaseAt = claim?.releaseAt ?? 0;
  const running = state.data !== undefined && state.data.now < releaseAt;
  const now = useLedgerClock(state.data?.now);
  const reload = () => {
    state.reload();
    history.reload();
    published.reload();
    publishedClaim.reload();
  };
  useEffect(() => {
    // The delay just ended: the money may be sent from now on.
    if (running && now >= releaseAt) state.reload();
  }, [running && now >= releaseAt]);

  const recording = findRecording(deployment.contractId, name, claim ?? null);
  const unsubmitted =
    state.data && publishedClaim.data && isUnsubmitted(publishedClaim.data, state.data.claim)
      ? publishedClaim.data
      : null;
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
      {published.data === false && (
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

      <section aria-labelledby="money-title">
        <h2 id="money-title">Money waiting</h2>
        {state.data ? (
          <>
            {waiting.length === 0 ? (
              <p>Nothing waits for this package now, in {TOKENS.map(({ symbol }) => symbol).join(" or ")}.</p>
            ) : (
              <p class="money">
                {waiting.map(({ amount, token }) => (
                  <span>{formatAmount(amount, token)}</span>
                ))}
              </p>
            )}
            {published.data && !recording && (
              <p>
                <a class="button primary" href={formatRoute({ testData, page: "fund", name })}>
                  Pay this package
                </a>
              </p>
            )}
          </>
        ) : (
          !state.error && <Skeleton lines={2} label="Reading the contract" />
        )}
        {state.error && <LoadError title="The contract could not be read" source={state} />}
      </section>

      {state.data && (
        <>
          <section aria-labelledby="claim-title">
            <h2 id="claim-title">Claim</h2>
            {claim ? (
              <StandingClaimSummary claim={claim} recording={recording} />
            ) : (
              <p>Nobody has claimed this package yet.</p>
            )}
            {unsubmitted && (
              <Notice
                tone={unsubmitted.signed ? "info" : "warning"}
                title={
                  unsubmitted.signed
                    ? "A newer claim is published and not submitted yet"
                    : "A newer claim is published, but the contract would refuse it"
                }
              >
                <p>
                  Claim {unsubmitted.sequence} pays <FullAddress address={unsubmitted.address} />.
                </p>
                {unsubmitted.signed ? (
                  <>
                    <p>Its npm signature matches the contract's key. Anyone can submit it:</p>
                    <Command text={bumptipCommand("claim", name)} />
                  </>
                ) : (
                  <p>Its signature does not match the npm key the contract trusts.</p>
                )}
              </Notice>
            )}
            <ClaimTimeline
              name={name}
              mode={mode}
              now={now}
              // A recorded claim is finished: what others paid since then does not reopen it.
              timeline={describeClaim({
                claim: state.data.claim,
                waiting: waiting.length > 0 && !recording,
                now,
                claimDelay: deployment.claimDelay,
                history: recording ? { since: 0, events: recording.events } : (history.data ?? null),
              })}
              history={history}
            />
          </section>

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

function StandingClaimSummary({
  claim,
  recording,
}: {
  claim: StandingClaim;
  recording: Recording | null;
}) {
  return (
    <>
      <dl class="summary">
        <dt>Pays</dt>
        <dd>
          <FullAddress address={claim.payout} />
        </dd>
        <dt>Number</dt>
        <dd>{claim.sequence}</dd>
      </dl>
      {recording ? (
        <p>
          This is an example, recorded on <Time seconds={recording.recordedAt} />: its steps stay
          here once Stellar servers have forgotten them, and its transactions stay in the explorer.
          Its number is the largest the contract accepts, so nobody can replace this claim.
        </p>
      ) : (
        <p>
          New payments follow this claim until a larger number replaces it. If the npm account was
          stolen, that may never happen: check with the author that this address is theirs before you
          pay.
        </p>
      )}
    </>
  );
}

function ClaimTimeline({
  name,
  mode: { testData, deployment },
  now,
  timeline: { published, submitted, delay, paid },
  history,
}: {
  name: string;
  mode: Mode;
  now: number;
  timeline: Timeline;
  history: Loaded<History>;
}) {
  const oldest = history.data && <Time seconds={history.data.since} />;
  return (
    <ol class="timeline">
      <Step state={published.state} title="Published">
        {published.state === "done"
          ? testData
            ? "A version whose number holds this address was published, in a fake registry."
            : "Whoever controls the npm account published a version whose number holds this address."
          : `Waiting for the author of ${name} to publish a version whose number is their address.`}
      </Step>
      <Step state={submitted.state} title="Submitted">
        {submitted.time === undefined ? (
          "Anyone brings the signature to the contract, which checks it."
        ) : (
          <>
            The contract accepted {testData ? "the fake registry's" : "npm's"} signature on{" "}
            <Time seconds={submitted.time} />.{" "}
            {submitted.hash ? (
              <TransactionLink hash={submitted.hash} />
            ) : history.data ? (
              <>Its transaction is no longer listed: servers only keep events since {oldest}.</>
            ) : null}
          </>
        )}
      </Step>
      <Step state={delay.state} title="Public delay">
        {delay.ends === undefined ? (
          `Lasts ${inWords(deployment.claimDelay)}. Payers can take their money back meanwhile.`
        ) : delay.state === "current" ? (
          <>
            {formatDuration(delay.ends - now)} left, until <Time seconds={delay.ends} />. Payers can
            take their money back meanwhile.
          </>
        ) : (
          <>
            Over since <Time seconds={delay.ends} />.
          </>
        )}
      </Step>
      <Step state={paid.state} title="Paid">
        {paid.outcome === undefined && "After the delay, anyone can send the money to the claimed address."}
        {paid.outcome === "ready" && "The money is ready: anyone can send it to the claimed address, below."}
        {paid.outcome === "paid" && "The money was sent to the claimed address."}
        {paid.outcome === "nothing" && "Nothing to send: no money has been paid out since this claim."}
        {paid.outcome === "forgotten" && (
          <>
            Nothing waits now. Whether money was sent before cannot be told here: servers only keep
            events since {oldest}.
          </>
        )}
        {paid.outcome === "unread" &&
          (history.loading ? "Looking for payments…" : "Nothing waits now. Past payments could not be read.")}
        {paid.outcome === "ready" && paid.hashes.length > 0 && " Already sent before, for this claim:"}
        {paid.hashes.map((hash, index) => (
          <>
            {" "}
            <TransactionLink hash={hash}>
              {paid.hashes.length > 1
                ? `View payment ${paid.hashes.length - index}`
                : paid.outcome === "ready"
                  ? "View past payment"
                  : "View transaction"}
            </TransactionLink>
          </>
        ))}
      </Step>
    </ol>
  );
}

function Step({
  state,
  title,
  children,
}: {
  state: StepState;
  title: string;
  children: ComponentChildren;
}) {
  return (
    <li class={state} aria-current={state === "current" ? "step" : undefined}>
      <h3>
        {title} <span class="step-state">{STATE_NAMES[state]}</span>
      </h3>
      <p>{children}</p>
    </li>
  );
}

/** Offers to send what waits. Stays after the last payment to say that it passed. */
function Release({
  name,
  mode: { escrow },
  waiting,
  claim,
  onDone,
}: {
  name: string;
  mode: Mode;
  waiting: PackageState["balances"];
  claim: StandingClaim;
  onDone(): void;
}) {
  const { wallet } = useWallet();
  const { state, run, check } = useTransaction(escrow, onDone);
  const busy = state.status === "signing" || state.status === "sending";
  if (waiting.length === 0 && state.status === "idle") return null;
  return (
    <section aria-labelledby="release-title">
      <h2 id="release-title">Send the money to the claimed address</h2>
      <p>
        Any account can do it and only pays the network fee. The money goes to{" "}
        <FullAddress address={claim.payout} />.
      </p>
      {wallet ? (
        <div class="actions start">
          {waiting.map(({ token, amount }) => (
            <button
              type="button"
              class="primary"
              aria-busy={busy}
              onClick={() => run(wallet, (signer) => escrow.release(signer, name, token.contractId))}
            >
              Send {formatAmount(amount, token)}
            </button>
          ))}
        </div>
      ) : (
        <WalletPanel />
      )}
      <TransactionProgress state={state} check={check} />
      {state.status === "done" && (
        <Notice tone="success" title="The money was sent to the claimed address">
          <p>
            <TransactionLink hash={state.hash} />
          </p>
        </Notice>
      )}
    </section>
  );
}

/** Shows what the visitor paid. `read` is the latest reading of the contract: a new one reads the payments again. */
function Refunds({
  name,
  mode: { escrow, deployment },
  read,
  now,
  onDone,
}: {
  name: string;
  mode: Mode;
  read: PackageState;
  now: number;
  onDone(): void;
}) {
  const { wallet } = useWallet();
  const { claim } = read;
  const deposits = useLoad(async () => {
    if (!wallet) return [];
    const found = await Promise.all(
      TOKENS.map(async (token) => ({
        token,
        deposit: await retry(() => escrow.getDeposit(wallet.address, name, token.contractId)),
      })),
    );
    return found.filter((line): line is { token: Token; deposit: Deposit } => line.deposit !== null);
  }, [read]);
  const { state, run, check } = useTransaction(escrow, onDone);
  const busy = state.status === "signing" || state.status === "sending";
  return (
    <section aria-labelledby="refund-title">
      <h2 id="refund-title">Your payments</h2>
      {!wallet && (
        <>
          <p>Connect the account you paid with to see what you can take back, and when.</p>
          <WalletPanel paidBefore />
        </>
      )}
      {wallet && deposits.error && <LoadError title="Your payments could not be read" source={deposits} />}
      {wallet && !deposits.data && deposits.loading && <Skeleton lines={2} label="Reading your payments" />}
      {wallet && deposits.data?.length === 0 && (
        <p>
          The account {shortAddress(wallet.address)} has nothing waiting for this package: it never
          paid, or the money was sent or taken back.
        </p>
      )}
      {wallet &&
        deposits.data?.map(({ token, deposit }) => {
          const refund = describeRefund(deposit, claim, now, deployment.refundPeriod);
          return (
            <div class="payment">
              <p>
                <strong>{formatAmount(deposit.amount, token)}</strong>, latest payment on{" "}
                <Time seconds={deposit.fundedAt} />.{" "}
                {refund.open ? (
                  refund.until ? (
                    <>
                      You can take it back until <Time seconds={refund.until} />, while the claim's
                      delay runs.
                    </>
                  ) : (
                    "You can take it back: nobody collected it in time."
                  )
                ) : (
                  <>
                    You can take it back from <Time seconds={refund.from} />, or earlier if a new
                    claim starts a delay.
                    {claim && " Until then, anyone can send it to the claimed address."}
                  </>
                )}
              </p>
              {refund.open && (
                <button
                  type="button"
                  aria-busy={busy}
                  onClick={() => run(wallet, (signer) => escrow.refund(signer, name, token.contractId))}
                >
                  Take back {formatAmount(deposit.amount, token)}
                </button>
              )}
            </div>
          );
        })}
      <TransactionProgress state={state} check={check} />
      {state.status === "done" && (
        <Notice tone="success" title="The money is back in your account">
          <p>
            <TransactionLink hash={state.hash} />
          </p>
        </Notice>
      )}
    </section>
  );
}

function AuthorHelp({ name, mode: { testData } }: { name: string; mode: Mode }) {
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
          Submit it, which starts the public delay:
          <Command text={bumptipCommand("claim", name, "", testData)} />
        </li>
      </ol>
      {!testData && (
        <p class="secondary">
          We have not tried yet whether npm accepts and signs such a version number.
        </p>
      )}
    </section>
  );
}

function Activity({ history, recording }: { history: Loaded<History>; recording: Recording | null }) {
  const { data, error } = history;
  const listed = data?.events.slice(0, MAX_LISTED_EVENTS) ?? [];
  // Not before the server answered: it may still have them.
  const recorded = data || error ? findMissing(recording, listed) : [];
  return (
    <section aria-labelledby="activity-title">
      <h2 id="activity-title">Recent activity</h2>
      {error && <LoadError title="Recent activity could not be read" source={history} />}
      {!data && !error && <Skeleton lines={3} label="Reading recent activity" />}
      {data && (
        <p class="secondary">
          Stellar servers only keep events for a few days: they list nothing before{" "}
          <Time seconds={data.since} />.
          {recorded.length > 0 && " The lines marked as recorded were kept with this site."}
        </p>
      )}
      {data && listed.length + recorded.length === 0 && (
        <p>Nothing happened to this package since then.</p>
      )}
      {listed.length + recorded.length > 0 && (
        <table class="stacked">
          <thead>
            <tr>
              <th scope="col">What happened</th>
              <th scope="col">When</th>
              <th scope="col">Proof</th>
            </tr>
          </thead>
          <tbody>
            {[...listed, ...recorded].map((event) => (
              <tr key={event.hash + event.type}>
                <td>
                  {describeEvent(event)}
                  {recorded.includes(event) && " (recorded)"}
                </td>
                <td>
                  <Time seconds={event.time} />
                </td>
                <td>
                  <TransactionLink hash={event.hash} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && data.events.length > MAX_LISTED_EVENTS && (
        <p class="secondary">
          The latest {MAX_LISTED_EVENTS} of {data.events.length} events.
        </p>
      )}
    </section>
  );
}

function describeEvent(event: PackageEvent): string {
  if (event.type === "claimed") {
    return `Claim ${event.sequence} submitted, pays ${shortAddress(event.payout)}`;
  }
  // Anyone can pay with a token of their own: its symbol would prove nothing.
  const token = TOKENS.find(({ contractId }) => contractId === event.token);
  const amount = token ? formatAmount(event.amount, token) : "An unknown token";
  switch (event.type) {
    case "funded":
      return `${amount} paid by ${shortAddress(event.payer)}`;
    case "refunded":
      return `${amount} taken back by ${shortAddress(event.payer)}`;
    case "released":
      return `${amount} sent to the claimed address, ${shortAddress(event.payout)}`;
  }
}
