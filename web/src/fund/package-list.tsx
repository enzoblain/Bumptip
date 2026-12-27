import type { Token } from "bumptip/core/deployments.ts";
import { MAX_PAYMENTS } from "bumptip/core/escrow.ts";
import { formatAmount } from "bumptip/core/format.ts";
import { Notice } from "../components/notice.tsx";
import type { Split } from "../payment.ts";
import { countPackages, Rounding } from "./split.tsx";
import { MAX_CHECKED, type PackageList, type SkippedPackage } from "./use-package-list.ts";

const REASONS: Record<SkippedPackage["reason"], string> = {
  "invalid-name": "Not a name npm allows",
  "not-registry": "Not installed from npm: a workspace, a folder, a repository or a web address",
  "not-public": "Not public on npm: private, or this name does not exist",
  unchecked: "npm did not answer, so nobody can tell whether it exists",
  "not-asked": `Not looked up: this page asks npm about ${MAX_CHECKED} packages at most`,
  "over-limit": `One payment covers ${MAX_PAYMENTS} packages at most. Pay the others in a second one`,
};

/** Lists the packages that can be paid, and what each one gets. */
export function PackagesToPay({
  names,
  list: { checking, progress, paid, skipped, leftOut },
  split,
  token,
  onInclude,
  onChangeFile,
}: {
  /** Every package of the file, in its order. */
  names: string[];
  list: PackageList;
  /** Null while the amount cannot be shared. */
  split: Split | null;
  token: Token;
  onInclude(name: string, included: boolean): void;
  /** Absent when the page is about one package, without a file. */
  onChangeFile: (() => void) | undefined;
}) {
  return (
    <section aria-labelledby="list-title" aria-busy={checking}>
      <div class="title-row">
        <h2 id="list-title">
          {checking
            ? "Looking up the packages on npm"
            : `${countPackages(paid.length)} to pay`}
        </h2>
        {onChangeFile && (
          <button type="button" onClick={onChangeFile}>
            Change package.json
          </button>
        )}
      </div>
      <p role="status" class="secondary">
        {checking
          ? `${progress.checked} of ${progress.total} checked`
          : skipped.length > 0 && `${skipped.length} skipped, with the reason below`}
      </p>
      {!checking && paid.length === 0 && leftOut.size > 0 && (
        <Notice tone="info" title="Keep at least one package">
          <p>Tick a package below to pay it.</p>
        </Notice>
      )}
      {!checking && paid.length === 0 && leftOut.size === 0 && (
        <Notice tone="info" title="No package here can be paid">
          <p>Only public npm packages can. See why each one is skipped, or use another file.</p>
        </Notice>
      )}
      {!checking && (paid.length > 0 || leftOut.size > 0) && (
        <table>
          <thead>
            <tr>
              <th scope="col">Package</th>
              <th scope="col" class="number">
                Gets
              </th>
            </tr>
          </thead>
          <tbody>
            {names
              .filter((listed) => paid.includes(listed) || leftOut.has(listed))
              .map((listed) => {
                const share = split?.payments.find((payment) => payment.package === listed);
                return (
                  <tr key={listed}>
                    <th scope="row">
                      <label class="check">
                        <input
                          type="checkbox"
                          checked={!leftOut.has(listed)}
                          onChange={({ currentTarget }) => onInclude(listed, currentTarget.checked)}
                        />
                        <code>{listed}</code>
                      </label>
                    </th>
                    <td class="number">
                      {leftOut.has(listed)
                        ? "Left out"
                        : share && formatAmount(share.amount, token)}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      )}
      {!checking && split && <Rounding split={split} token={token} />}
    </section>
  );
}

/** Lists the packages that get nothing, with the reason. */
export function SkippedPackages({
  skipped,
  onCheckAgain,
}: {
  skipped: SkippedPackage[];
  onCheckAgain(): void;
}) {
  return (
    <section aria-labelledby="skipped-title">
      <h2 id="skipped-title">{skipped.length} skipped</h2>
      <table class="stacked">
        <thead>
          <tr>
            <th scope="col">Package</th>
            <th scope="col">Why it gets nothing</th>
          </tr>
        </thead>
        <tbody>
          {skipped.map(({ name: skippedName, reason }) => (
            <tr>
              <th scope="row">
                <code>{skippedName}</code>
              </th>
              <td>{REASONS[reason]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {skipped.some(({ reason }) => reason === "unchecked") && (
        <button type="button" onClick={onCheckAgain}>
          Ask npm again
        </button>
      )}
    </section>
  );
}
