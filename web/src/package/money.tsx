import { TOKENS } from "../../../cli/src/core/deployments.ts";
import { formatAmount } from "../../../cli/src/core/format.ts";
import { LoadError, Skeleton } from "../components/loading.tsx";
import { formatRoute } from "../route.ts";
import type { Loaded } from "../use-load.ts";
import type { Balance, PackageState } from "./use-package.ts";

/** Shows what waits for the package, and leads to its payment. */
export function Money({
  name,
  testData,
  state,
  waiting,
  payable,
}: {
  name: string;
  testData: boolean;
  state: Loaded<PackageState>;
  waiting: Balance[];
  /** Whether someone could collect a new payment. */
  payable: boolean;
}) {
  return (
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
          {payable && (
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
  );
}
