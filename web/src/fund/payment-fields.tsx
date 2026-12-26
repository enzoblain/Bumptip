import type { Token } from "../../../cli/src/core/deployments.ts";
import { Notice } from "../components/notice.tsx";
import { WalletPanel } from "../components/wallet-panel.tsx";
import type { Dependencies } from "../package-json.ts";
import type { Draft } from "../storage.ts";
import { AmountFields } from "./amount-fields.tsx";
import { PackagesToPay, SkippedPackages } from "./package-list.tsx";
import type { PackageList } from "./use-package-list.ts";
import type { PaymentFlow } from "./use-payment.ts";

/** What to fill in once the packages are known: the amount, who gets it and who pays. */
export function PaymentFields({
  dependencies,
  list,
  payment,
  amount,
  token,
  onEdit,
  onInclude,
  onChangeFile,
  onCheckAgain,
}: {
  dependencies: Dependencies;
  list: PackageList;
  payment: PaymentFlow;
  /** As it was typed. */
  amount: string;
  token: Token;
  onEdit(change: Partial<Draft>): void;
  onInclude(name: string, included: boolean): void;
  /** Absent when the page is about one package. */
  onChangeFile: (() => void) | undefined;
  onCheckAgain(): void;
}) {
  const { errors, reviewing } = payment;
  const { checking, skipped } = list;
  const canPay = !checking && list.paid.length > 0;
  return (
    <>
      {canPay && (
        <AmountFields
          amount={amount}
          token={token}
          split={payment.preview}
          error={errors.amount}
          onAmount={(typed) => onEdit({ amount: typed })}
          onToken={(symbol) => onEdit({ symbol })}
          onLeave={payment.validateAmount}
        />
      )}
      <PackagesToPay
        names={dependencies.names}
        list={list}
        split={payment.preview}
        token={token}
        onInclude={onInclude}
        onChangeFile={onChangeFile}
      />
      {!checking && skipped.length > 0 && (
        <SkippedPackages skipped={skipped} onCheckAgain={onCheckAgain} />
      )}
      {canPay && (
        <>
          <section aria-labelledby="account-title">
            <h2 id="account-title">Account that pays</h2>
            <WalletPanel />
          </section>
          {errors.review && (
            <Notice tone="error" title="The payment is not ready">
              <p>{errors.review}</p>
            </Notice>
          )}
          <div class="actions">
            <button type="button" class="primary" aria-busy={reviewing} onClick={payment.openReview}>
              {reviewing ? "Looking for existing claims…" : "Review payment"}
            </button>
          </div>
        </>
      )}
    </>
  );
}
