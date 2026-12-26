import { useEffect, useRef } from "preact/hooks";
import { TOKENS, XLM } from "../../cli/src/core/deployments.ts";
import { FileChooser } from "./fund/file-chooser.tsx";
import { HowItWorks } from "./fund/how-it-works.tsx";
import { PaymentFields } from "./fund/payment-fields.tsx";
import { LastPayment, PaymentDone } from "./fund/payment-result.tsx";
import { PaymentReview } from "./fund/payment-review.tsx";
import { useDraft } from "./fund/use-draft.ts";
import { usePackageList } from "./fund/use-package-list.ts";
import { usePayment } from "./fund/use-payment.ts";
import type { Mode } from "./mode.ts";
import type { Dependencies } from "./package-json.ts";
import { formatRoute } from "./route.ts";
import type { Draft } from "./storage.ts";

/** Pays the dependencies of a `package.json`, or one package when `name` is given. */
export function FundPage({ mode, name }: { mode: Mode; name?: string }) {
  const { testData, deployment } = mode;
  const [draft, changeDraft] = useDraft(testData, name === undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  const token = TOKENS.find(({ symbol }) => symbol === draft.symbol) ?? XLM;
  const list = usePackageList(mode);
  const { dependencies, paid: packages } = list;
  const payment = usePayment(mode, { amount: draft.amount, token, packages }, () =>
    document.getElementById("amount")?.focus(),
  );
  const { review, paid, state } = payment;

  useEffect(() => {
    if (name !== undefined) openList({ names: [name], skipped: [] });
  }, []);

  /** Changes what the form asks for: a review that loads would no longer describe it. */
  const editDraft = (change: Partial<Draft>) => {
    changeDraft(change);
    payment.cancelReview();
  };
  const include = (listed: string, included: boolean) => {
    list.setIncluded(listed, included);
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
    changeDraft({ text: "" });
    if (name !== undefined) location.hash = formatRoute({ testData, page: "fund" });
  };

  if (state.status === "done" && paid) {
    return (
      <PaymentDone
        paid={paid}
        claimed={review && review.claims.map((claim) => claim.name)}
        mode={mode}
        findAuthorPage={list.findAuthorPage}
        onStartAgain={startAgain}
      />
    );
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
            onInput={(text) => changeDraft({ text })}
            onRead={openList}
          />
        </>
      )}
      {dependencies && (
        <PaymentFields
          dependencies={dependencies}
          list={list}
          payment={payment}
          amount={draft.amount}
          token={token}
          onEdit={editDraft}
          onInclude={include}
          onChangeFile={name === undefined ? changeFile : undefined}
          onCheckAgain={checkAgain}
        />
      )}
    </>
  );
}
