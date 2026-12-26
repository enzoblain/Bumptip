import { useEffect, useRef, useState } from "preact/hooks";
import { TOKENS, XLM } from "../../cli/src/core/deployments.ts";
import { Notice } from "./components/notice.tsx";
import { WalletPanel } from "./components/wallet-panel.tsx";
import { AmountFields } from "./fund/amount-fields.tsx";
import { FileChooser } from "./fund/file-chooser.tsx";
import { HowItWorks } from "./fund/how-it-works.tsx";
import { PackagesToPay, SkippedPackages } from "./fund/package-list.tsx";
import { LastPayment, PaymentDone } from "./fund/payment-result.tsx";
import { PaymentReview } from "./fund/payment-review.tsx";
import { usePackageList } from "./fund/use-package-list.ts";
import { usePayment } from "./fund/use-payment.ts";
import type { Mode } from "./mode.ts";
import type { Dependencies } from "./package-json.ts";
import { formatRoute } from "./route.ts";
import { loadDraft, saveDraft, type Draft } from "./storage.ts";

const DEFAULT_AMOUNT = "10";

/** Pays the dependencies of a `package.json`, or one package when `name` is given. */
export function FundPage({ mode, name }: { mode: Mode; name?: string }) {
  const { testData, deployment } = mode;
  const draftKey = `${testData ? "test-" : ""}draft`;
  const [draft, setDraft] = useState<Draft>(
    () => loadDraft(draftKey) ?? { text: "", amount: DEFAULT_AMOUNT, symbol: XLM.symbol },
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const token = TOKENS.find(({ symbol }) => symbol === draft.symbol) ?? XLM;
  const list = usePackageList(mode);
  const { dependencies, checking, paid: packages, skipped } = list;
  const payment = usePayment(mode, { amount: draft.amount, token, packages }, () =>
    document.getElementById("amount")?.focus(),
  );
  const { errors, review, reviewing, paid, state } = payment;

  useEffect(() => {
    if (name === undefined) saveDraft(draftKey, draft);
  }, [draft]);
  useEffect(() => {
    if (name !== undefined) openList({ names: [name], skipped: [] });
  }, []);

  /** Changes what the form asks for: a review that loads would no longer describe it. */
  const editDraft = (change: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...change }));
    payment.cancelReview();
  };
  const focusOnceChecked = async (check: Promise<boolean>) => {
    if (await check) heading.current?.focus();
  };
  const openList = (found: Dependencies) => {
    payment.cancelReview();
    void focusOnceChecked(list.open(found));
  };
  const checkAgain = () => {
    payment.cancelReview();
    void focusOnceChecked(list.checkAgain());
  };
  const changeFile = () => {
    list.close();
    payment.cancelReview();
  };
  const startAgain = () => {
    payment.closeResult();
    changeFile();
    setDraft((current) => ({ ...current, text: "" }));
    if (name !== undefined) location.hash = formatRoute({ testData, page: "fund" });
  };

  if (state.status === "done" && paid) {
    return <PaymentDone paid={paid} testData={testData} onStartAgain={startAgain} />;
  }
  if (paid && !review && state.status !== "idle") {
    return (
      <LastPayment paid={paid} state={state} check={payment.check} onClose={payment.closeResult} />
    );
  }
  if (review) {
    return (
      <PaymentReview
        review={review}
        payment={payment}
        deployment={deployment}
        onLeaveOut={(claimed) => {
          list.setIncluded(claimed, false);
          payment.edit();
        }}
      />
    );
  }

  const canPay = !checking && packages.length > 0;
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        {name === undefined
          ? "Pay the npm packages you use, even if their authors never signed up"
          : `Pay ${name}`}
      </h1>
      {!dependencies && (
        <>
          <HowItWorks mode={mode} />
          <FileChooser
            text={draft.text}
            sample={mode.sample}
            onInput={(text) => setDraft((current) => ({ ...current, text }))}
            onRead={openList}
          />
        </>
      )}
      {dependencies && (
        <>
          {canPay && (
            <AmountFields
              amount={draft.amount}
              token={token}
              error={errors.amount}
              onAmount={(amount) => editDraft({ amount })}
              onToken={(symbol) => editDraft({ symbol })}
              onLeave={payment.validateAmount}
            />
          )}
          <PackagesToPay
            names={dependencies.names}
            list={list}
            split={payment.preview}
            token={token}
            onInclude={(listed, included) => {
              list.setIncluded(listed, included);
              payment.cancelReview();
            }}
            onChangeFile={name === undefined ? changeFile : undefined}
          />
          {!checking && skipped.length > 0 && (
            <SkippedPackages skipped={skipped} onCheckAgain={checkAgain} />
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
                <button
                  type="button"
                  class="primary"
                  aria-busy={reviewing}
                  onClick={payment.openReview}
                >
                  {reviewing ? "Looking for existing claims…" : "Review payment"}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
