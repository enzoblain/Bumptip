import { TOKENS } from "../../../cli/src/core/deployments.ts";
import { formatAmount } from "../../../cli/src/core/format.ts";
import type { History, PackageEvent } from "../../../cli/src/core/history.ts";
import { shortAddress, TransactionLink } from "../components/links.tsx";
import { LoadError, Skeleton } from "../components/loading.tsx";
import { Time } from "../components/time.tsx";
import { findMissing, type Recording } from "../recorded.ts";
import type { Loaded } from "../use-load.ts";

const MAX_LISTED_EVENTS = 20;

/** Lists what happened to the package lately, with what was recorded before servers forgot it. */
export function Activity({ history, recording }: { history: Loaded<History>; recording: Recording | null }) {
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
