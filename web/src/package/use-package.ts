import { useEffect } from "preact/hooks";
import { placeNumber, type Placement } from "../../../cli/src/core/claim-rule.ts";
import type { StandingClaim } from "../../../cli/src/core/contract-values.ts";
import { TOKENS, type Token } from "../../../cli/src/core/deployments.ts";
import type { PublishedClaim } from "../../../cli/src/core/registry.ts";
import { retry } from "../../../cli/src/core/retry.ts";
import { isSignedWith } from "../../../cli/src/core/signature.ts";
import type { Mode } from "../mode.ts";
import { useLedgerClock } from "../use-ledger-clock.ts";
import { useLoad } from "../use-load.ts";

/** An amount that waits for the package, in one token. */
export interface Balance {
  token: Token;
  amount: bigint;
}

/** What the contract says about a package. */
export interface PackageState {
  claim: StandingClaim | null;
  balances: Balance[];
  now: number;
}

/** A claim published on npm that is not the one that stands. */
export interface OtherClaim extends PublishedClaim {
  /** Whether the contract would accept its signature. */
  signed: boolean;
  /** Whether the contract would accept its number now. */
  placement: Placement;
}

/** Reads everything the page of a package shows, each part on its own: one that fails does not hide the others. */
export function usePackage({ escrow, findPackage, findClaim }: Mode, name: string) {
  const state = useLoad<PackageState>(async () => {
    const [claim, now, ...amounts] = await Promise.all([
      retry(() => escrow.getClaim(name)),
      retry(() => escrow.ledgerTime()),
      ...TOKENS.map(({ contractId }) => retry(() => escrow.balance(name, contractId))),
    ]);
    return { claim, now, balances: TOKENS.map((token, index) => ({ token, amount: amounts[index]! })) };
  }, []);
  const history = useLoad(() => retry(() => escrow.history(name)), []);
  const published = useLoad(() => retry(() => findPackage(name)), []);
  const publishedClaim = useLoad(async () => {
    const found = await retry(() => findClaim(name));
    if (!found) return null;
    // Checked with the contract's key: npm's own list cannot be read from a browser.
    const key = new Uint8Array(await retry(() => escrow.npmKey()));
    return { ...found.claim, signed: await isSignedWith(found.manifest, key) };
  }, []);

  const releaseAt = state.data?.claim?.releaseAt ?? 0;
  const running = state.data !== undefined && state.data.now < releaseAt;
  /** The network's time, which goes on between two readings. */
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

  return {
    state,
    history,
    /** The package on npm, or null when it has none. */
    published,
    publishedClaim,
    otherClaim: state.data ? describeOther(publishedClaim.data, state.data.claim) : null,
    /** What waits for the package, without the tokens it has none of. */
    waiting: state.data?.balances.filter(({ amount }) => amount > 0n) ?? [],
    now,
    reload,
  };
}

/**
 * Keeps a published claim that the contract does not have. A stale one only
 * matters when it pays someone else than the claim that stands: its author
 * needs to know why it does not count.
 */
function describeOther(
  published: Omit<OtherClaim, "placement"> | null | undefined,
  standing: StandingClaim | null,
): OtherClaim | null {
  if (!published) return null;
  const placement = placeNumber(published.sequence, standing);
  if (placement === "stale" && published.address === standing?.payout) return null;
  return { ...published, placement };
}
