import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { TOKENS, type Token } from "../../cli/src/core/deployments.ts";
import { MAX_PAYMENTS } from "../../cli/src/core/escrow.ts";
import { formatAmount } from "../../cli/src/core/format.ts";
import { retry } from "../../cli/src/core/retry.ts";
import {
  CompleteClaimLink,
  FocusedHeading,
  FullAddress,
  inWords,
  Notice,
  Time,
  TransactionLink,
  TransactionProgress,
  WalletPanel,
} from "./components.tsx";
import { mapLimited } from "./concurrency.ts";
import { explain, useTransaction, useWallet } from "./hooks.ts";
import type { Mode } from "./mode.ts";
import { readDependencies, type Dependencies, type SkipReason } from "./package-json.ts";
import {
  parseAmount,
  selectPackages,
  splitAmount,
  type Availability,
  type Split,
} from "./payment.ts";
import { PendingPayments, type PendingPayment } from "./pending.ts";
import {
  findChangedClaims,
  InsufficientBalance,
  LatestRequest,
  prepareReview,
  readClaims,
  type Review,
} from "./review.ts";
import { formatRoute } from "./route.ts";
import { loadDraft, saveDraft, type Draft } from "./storage.ts";

const DEFAULT_AMOUNT = "10";
/** The default token, and the one network fees are paid in. */
const XLM = TOKENS.find(({ symbol }) => symbol === "XLM")!;
/** Enough to fill a payment, without asking npm about thousands of names. */
const MAX_CHECKED = 300;
const NPM_REQUESTS = 8;
/** One payment under way for each contract, whatever the page that sent it. */
const PENDING = { real: new PendingPayments("pending"), test: new PendingPayments("test-pending") };

const REASONS: Record<Exclude<SkipReason, "left-out">, string> = {
  "invalid-name": "Not a name npm allows",
  "not-registry": "Not installed from npm: a workspace, a folder, a repository or a web address",
  "not-public": "Not public on npm: private, or this name does not exist",
  unchecked: "npm did not answer, so nobody can tell whether it exists",
  "not-asked": `Not looked up: this page asks npm about ${MAX_CHECKED} packages at most`,
  "over-limit": `One payment covers ${MAX_PAYMENTS} packages at most. Pay the others in a second one`,
};

/** Pays the dependencies of a `package.json`, or one package when `name` is given. */
export function FundPage({ mode, name }: { mode: Mode; name?: string }) {
  const { testData, escrow, deployment } = mode;
  const { wallet } = useWallet();
  const draftKey = `${testData ? "test-" : ""}draft`;
  const payments = testData ? PENDING.test : PENDING.real;
  const [draft, setDraft] = useState<Draft>(
    () => loadDraft(draftKey) ?? { text: "", amount: DEFAULT_AMOUNT, symbol: XLM.symbol },
  );
  const [dependencies, setDependencies] = useState<Dependencies | null>(null);
  const [availability, setAvailability] = useState<ReadonlyMap<string, Availability>>(new Map());
  const [checking, setChecking] = useState(false);
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<{ file?: string; amount?: string; review?: string }>({});
  const [review, setReview] = useState<Review | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** Why the last press on "Pay" sent nothing. */
  const [stopped, setStopped] = useState<string | null>(null);
  const [paid, setPaid] = useState<PendingPayment | null>(() => payments.get());
  const request = useRef(new LatestRequest()).current;
  const checkRun = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const transaction = useTransaction(escrow, undefined, paid);
  const { state } = transaction;
  const token = TOKENS.find(({ symbol }) => symbol === draft.symbol) ?? XLM;
  const selection = useMemo(
    () => selectPackages(dependencies?.names ?? [], availability, leftOut),
    [dependencies, availability, leftOut],
  );
  // Packages left out keep their line in the list, to be taken back.
  const skipped = [...(dependencies?.skipped ?? []), ...selection.skipped].flatMap(
    ({ name: skippedName, reason }) => (reason === "left-out" ? [] : [{ name: skippedName, reason }]),
  );
  const busy = state.status === "signing" || state.status === "sending";

  /** Shows the payment that another page or tab sent, if its result is not known yet. */
  const followOther = (): boolean => {
    const other = payments.get();
    if (!other || transaction.busy.current) return false;
    onEdit();
    setReview(null);
    setPaid(other);
    transaction.follow(other);
    return true;
  };
  const latestFollow = useRef(followOther);
  latestFollow.current = () => state.status !== "done" && followOther();
  useEffect(() => payments.watch(() => latestFollow.current()), []);

  useEffect(() => {
    if (name === undefined) saveDraft(draftKey, draft);
  }, [draft]);
  useEffect(() => {
    if (name !== undefined) void check({ names: [name], skipped: [] });
  }, []);
  // Before anything can be pressed again: later, it would drop a review of the new account.
  useLayoutEffect(() => {
    onEdit();
    setReview(null);
  }, [wallet]);
  useEffect(() => {
    // Not before: a page that closed meanwhile showed nothing, and the next one must.
    if (paid && (state.status === "done" || state.status === "failed")) payments.settle(paid.hash);
  }, [state]);

  /** Asks npm about each package. `known` answers are kept. */
  const check = async (found: Dependencies, known = new Map<string, Availability>()) => {
    const run = ++checkRun.current;
    onEdit();
    setDependencies(found);
    setAvailability(known);
    setChecking(true);
    const answers = new Map(known);
    const names = found.names.slice(0, MAX_CHECKED).filter((candidate) => !answers.has(candidate));
    await mapLimited(names, NPM_REQUESTS, async (candidate) => {
      if (run !== checkRun.current) return;
      let answer: Availability;
      try {
        answer = (await retry(() => mode.isPublic(candidate), [1000])) ? "public" : "not-public";
      } catch {
        answer = "unchecked";
      }
      answers.set(candidate, answer);
      if (run === checkRun.current) setAvailability(new Map(answers));
    });
    if (run !== checkRun.current) return;
    setChecking(false);
    heading.current?.focus();
  };

  const readFile = (text: string) => {
    setDraft((current) => ({ ...current, text }));
    try {
      const found = readDependencies(text);
      setLeftOut(new Set());
      void check(found);
    } catch (error) {
      setErrors({ file: explain(error) });
      document.getElementById("package-json")?.focus();
    }
  };
  const openFile = async (file: File | undefined) => {
    if (!file) return;
    // Not read at all when it is too large: it could be anything.
    if (file.size > 1024 * 1024) {
      setErrors({ file: "This file is over 1 MB, too large for a package.json. Choose another one." });
      return;
    }
    readFile(await file.text());
  };
  const changeFile = () => {
    checkRun.current++;
    setChecking(false);
    setDependencies(null);
    onEdit();
  };

  const readSplit = () => {
    const amount = parseAmount(draft.amount, token);
    return { amount, split: splitAmount(amount, selection.paid, token) };
  };
  const preview = (() => {
    try {
      return readSplit().split;
    } catch {
      return null;
    }
  })();

  const validateAmount = () => {
    try {
      readSplit();
      setErrors((current) => ({ ...current, amount: undefined }));
      return true;
    } catch (error) {
      setErrors((current) => ({ ...current, amount: explain(error) }));
      return false;
    }
  };

  /** Drops the review under way: it would describe another payment than the form does now. */
  const onEdit = () => {
    request.cancel();
    setReviewing(false);
    setConfirming(false);
    setErrors({});
  };

  const openReview = async () => {
    if (reviewing || followOther()) return;
    if (!validateAmount()) {
      document.getElementById("amount")?.focus();
      return;
    }
    if (!wallet) {
      setErrors({ review: "Connect an account above first: it pays and signs." });
      return;
    }
    const isWanted = request.start();
    setErrors({});
    setReviewing(true);
    try {
      const order = { wallet, token, amount: readSplit().amount, packages: selection.paid };
      const prepared = await prepareReview(escrow, order);
      if (!isWanted()) return;
      transaction.reset();
      setStopped(null);
      setReview(prepared);
      scrollTo(0, 0);
    } catch (error) {
      if (!isWanted()) return;
      if (error instanceof InsufficientBalance) {
        setErrors({ amount: error.message });
        document.getElementById("amount")?.focus();
      } else setErrors({ review: explain(error) });
    } finally {
      if (isWanted()) setReviewing(false);
    }
  };

  const pay = async (reviewed: Review) => {
    if (busy || confirming) return;
    setStopped(null);
    try {
      await payments.exclusively(() => confirmAndSend(reviewed));
    } catch (error) {
      // The other tab may have sent its payment since: show it rather than a refusal.
      if (!followOther()) setStopped(explain(error));
    }
  };

  const confirmAndSend = async (reviewed: Review) => {
    if (followOther()) return;
    const { wallet: payer, token: paidToken, amount, split } = reviewed;
    const packages = split.payments.map((payment) => payment.package);
    const isWanted = request.start();
    setConfirming(true);
    try {
      // The review may have been open for hours, and money follows the claim that stands when it arrives.
      const reading = await readClaims(escrow, packages);
      if (!isWanted()) return;
      const changed = findChangedClaims(reviewed, reading);
      if (changed.length > 0) {
        transaction.reset();
        setReview(Object.freeze({ ...reviewed, ...reading }));
        setStopped(
          `What happens to the money changed since you opened this review, for ${changed.join(", ")}. Read it again below, then pay if you still want to.`,
        );
        scrollTo(0, 0);
        return;
      }
    } catch (error) {
      if (isWanted()) setStopped(explain(error));
      return;
    } finally {
      if (isWanted()) setConfirming(false);
    }
    await transaction.run(
      payer,
      (signer) => escrow.fund(signer, paidToken.contractId, split.payments),
      (signed) => {
        const payment = { ...signed, total: formatAmount(amount, paidToken), packages };
        payments.add(payment);
        setPaid(payment);
      },
    );
  };
  const closeResult = () => {
    if (paid) payments.settle(paid.hash);
    transaction.reset();
    setReview(null);
    setPaid(null);
    followOther();
  };
  const startAgain = () => {
    closeResult();
    changeFile();
    setDraft((current) => ({ ...current, text: "" }));
    if (name !== undefined) location.hash = formatRoute({ testData, page: "fund" });
  };

  if (state.status === "done" && paid) {
    return (
      <>
        <FocusedHeading>
          {paid.total} set aside for{" "}
          {paid.packages.length === 1 ? paid.packages[0] : countPackages(paid.packages.length)}
        </FocusedHeading>
        <p>
          The payment is confirmed on testnet. <TransactionLink hash={state.hash} />
        </p>
        <CompleteClaimLink />
        <h2>Follow what happens</h2>
        <p>
          Nobody warns the authors: tell them. Each package has a page to share, with its money and
          its claim.
        </p>
        <ul class="links">
          {paid.packages.map((paidName) => (
            <li>
              <a href={formatRoute({ testData, page: "package", name: paidName })}>
                <code>{paidName}</code>
              </a>
            </li>
          ))}
        </ul>
        <button type="button" class="primary" onClick={startAgain}>
          Pay other packages
        </button>
      </>
    );
  }

  if (paid && !review && state.status !== "idle") {
    return (
      <>
        <FocusedHeading>Your last payment</FocusedHeading>
        <p>
          {paid.total} for{" "}
          {paid.packages.length === 1 ? paid.packages[0] : countPackages(paid.packages.length)}.
        </p>
        <TransactionProgress state={state} check={transaction.check} />
        {(state.status === "failed" || state.status === "forgotten") && (
          <button type="button" class="primary" onClick={closeResult}>
            Prepare a payment
          </button>
        )}
      </>
    );
  }

  if (review) {
    // Named after the form's own values, to hide them: only the review counts here.
    const { wallet, token, split, amount, balance, fee, claims, now } = review;
    return (
      <>
        <FocusedHeading>Review your payment</FocusedHeading>
        {stopped && (
          <Notice tone="error" title="Nothing was sent">
            <p>{stopped}</p>
          </Notice>
        )}
        <dl class="summary">
          <dt>You pay</dt>
          <dd>
            {formatAmount(amount, token)}, plus a network fee of at most {formatAmount(fee, XLM)}
          </dd>
          <dt>To</dt>
          <dd>{countPackages(split.payments.length)}, in one transaction</dd>
          <dt>From</dt>
          <dd>
            <FullAddress address={wallet.address} />
            <br />
            It has {formatAmount(balance, token)}
          </dd>
          {claims.length < split.payments.length && (
            <>
              <dt>If nobody claims</dt>
              <dd>
                You can take the money back {inWords(deployment.refundPeriod)} after your latest
                payment to the package
              </dd>
            </>
          )}
        </dl>

        {claims.length > 0 && (
          <section aria-labelledby="claimed-title">
            <h2 id="claimed-title">
              {claims.length === 1 ? "1 package is" : `${claims.length} packages are`} already claimed
            </h2>
            <p>
              New money follows the claim that stands. Check that each address belongs to the author:
              if someone stole the npm account, the claim can be permanent, and every later payment
              goes to them, even after the owner recovers the account.
            </p>
            {claims.map(({ name: claimed, claim }) => (
              <Notice
                tone="warning"
                title={`${claimed}: ${formatAmount(split.payments.find((payment) => payment.package === claimed)!.amount, token)} will go to the address below`}
              >
                <p>
                  <FullAddress address={claim.payout} />
                </p>
                <p>
                  Claimed on <Time seconds={claim.releaseAt - deployment.claimDelay} />.{" "}
                  {now < claim.releaseAt ? (
                    <>
                      You can take your money back until <Time seconds={claim.releaseAt} />. After
                      that, anyone can send it to this address.
                    </>
                  ) : (
                    "Its public delay is over: your money can be sent there at once, and you may have no time to take it back."
                  )}
                </p>
                <button
                  type="button"
                  disabled={busy || confirming || state.status === "unconfirmed"}
                  onClick={() => {
                    setLeftOut(new Set([...leftOut, claimed]));
                    setReview(null);
                  }}
                >
                  Leave out {claimed}
                </button>
              </Notice>
            ))}
          </section>
        )}

        <h2>What each package gets</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">Package</th>
              <th scope="col" class="number">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {split.payments.map((payment) => (
              <tr>
                <th scope="row">
                  <code>{payment.package}</code>
                </th>
                <td class="number">{formatAmount(payment.amount, token)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Rounding split={split} token={token} />
        <TransactionProgress state={state} check={transaction.check} />
        {state.status !== "unconfirmed" && (
          <div class="actions">
            <button
              type="button"
              disabled={busy || confirming}
              onClick={() => {
                transaction.reset();
                setReview(null);
              }}
            >
              Edit payment
            </button>
            <button type="button" class="primary" aria-busy={busy || confirming} onClick={() => pay(review)}>
              {confirming ? "Checking the claims again…" : busy ? "Paying…" : `Pay ${formatAmount(amount, token)}`}
            </button>
          </div>
        )}
      </>
    );
  }

  const checked = dependencies?.names.filter((candidate) => availability.has(candidate)).length ?? 0;
  const toCheck = Math.min(dependencies?.names.length ?? 0, MAX_CHECKED);
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        {name === undefined
          ? "Pay the npm packages you use, even if their authors never signed up"
          : `Pay ${name}`}
      </h1>
      {!dependencies && <HowItWorks mode={mode} />}

      {!dependencies && (
        <section
          class="drop"
          aria-labelledby="file-title"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            void openFile(event.dataTransfer?.files[0]);
          }}
        >
          <h2 id="file-title">Choose what to pay</h2>
          <div class="field">
            <label for="package-json">Your package.json</label>
            <p id="package-json-help" class={errors.file ? "error" : "secondary"} role={errors.file ? "alert" : undefined}>
              {errors.file ?? "Paste it, drop the file here or choose it. It stays in your browser: only package names are sent, to npm and to Stellar."}
            </p>
            <textarea
              id="package-json"
              rows={5}
              spellcheck={false}
              autocomplete="off"
              value={draft.text}
              placeholder={'{ "dependencies": { "express": "^5.3.0" } }'}
              aria-invalid={errors.file !== undefined}
              aria-describedby="package-json-help"
              onInput={({ currentTarget }) => {
                setDraft({ ...draft, text: currentTarget.value });
                setErrors({});
              }}
            />
          </div>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="package.json file"
            onChange={({ currentTarget }) => {
              void openFile(currentTarget.files?.[0]);
              currentTarget.value = "";
            }}
          />
          <div class="actions">
            <button type="button" onClick={() => fileInput.current?.click()}>
              Choose a file
            </button>
            <button type="button" onClick={() => readFile(mode.sample)}>
              Use a sample
            </button>
            <button type="button" class="primary" onClick={() => readFile(draft.text)}>
              List packages
            </button>
          </div>
        </section>
      )}

      {dependencies && (
        <>
          {!checking && selection.paid.length > 0 && (
            <section aria-labelledby="amount-title">
              <h2 id="amount-title">Amount</h2>
              <div class="amount">
                <div class="field">
                  <label for="amount">Total to share equally</label>
                  <input
                    id="amount"
                    inputMode="decimal"
                    autocomplete="off"
                    value={draft.amount}
                    aria-invalid={errors.amount !== undefined}
                    aria-describedby="amount-help"
                    onInput={({ currentTarget }) => {
                      setDraft({ ...draft, amount: currentTarget.value });
                      onEdit();
                    }}
                    onBlur={validateAmount}
                  />
                </div>
                <div class="field">
                  <label for="token">Token</label>
                  <select
                    id="token"
                    value={token.symbol}
                    onChange={({ currentTarget }) => {
                      setDraft({ ...draft, symbol: currentTarget.value });
                      onEdit();
                    }}
                  >
                    {TOKENS.map(({ symbol }) => (
                      <option value={symbol}>{symbol}</option>
                    ))}
                  </select>
                </div>
              </div>
              <p id="amount-help" class={errors.amount ? "error" : "secondary"} role={errors.amount ? "alert" : undefined}>
                {errors.amount ??
                  (token === XLM
                    ? "Testnet XLM, worth nothing."
                    : `Testnet ${token.symbol}, worth nothing. An author needs a trustline for ${token.symbol} to collect it; XLM needs none.`)}
              </p>
            </section>
          )}

          <section aria-labelledby="list-title" aria-busy={checking}>
            <div class="title-row">
              <h2 id="list-title">
                {checking
                  ? "Looking up the packages on npm"
                  : `${countPackages(selection.paid.length)} to pay`}
              </h2>
              {name === undefined && (
                <button type="button" onClick={changeFile}>
                  Change package.json
                </button>
              )}
            </div>
            <p role="status" class="secondary">
              {checking
                ? `${checked} of ${toCheck} checked`
                : skipped.length > 0 && `${skipped.length} skipped, with the reason below`}
            </p>
            {!checking && selection.paid.length === 0 && (
              <Notice tone="info" title="No package here can be paid">
                <p>Only public npm packages can. See why each one is skipped, or use another file.</p>
              </Notice>
            )}
            {!checking && (selection.paid.length > 0 || leftOut.size > 0) && (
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
                  {dependencies.names
                    .filter((listed) => selection.paid.includes(listed) || leftOut.has(listed))
                    .map((listed) => {
                      const share = preview?.payments.find((payment) => payment.package === listed);
                      return (
                        <tr key={listed}>
                          <th scope="row">
                            <label class="check">
                              <input
                                type="checkbox"
                                checked={!leftOut.has(listed)}
                                onChange={({ currentTarget }) => {
                                  const next = new Set(leftOut);
                                  if (currentTarget.checked) next.delete(listed);
                                  else next.add(listed);
                                  setLeftOut(next);
                                  onEdit();
                                }}
                              />
                              <code>{listed}</code>
                            </label>
                          </th>
                          <td class="number">{leftOut.has(listed)
                              ? "Left out"
                              : share && formatAmount(share.amount, token)}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            )}
            {!checking && preview && <Rounding split={preview} token={token} />}
          </section>

          {!checking && skipped.length > 0 && (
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
                <button
                  type="button"
                  onClick={() =>
                    check(
                      dependencies,
                      new Map([...availability].filter(([, answer]) => answer !== "unchecked")),
                    )
                  }
                >
                  Ask npm again
                </button>
              )}
            </section>
          )}

          {!checking && selection.paid.length > 0 && (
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
                <button type="button" class="primary" aria-busy={reviewing} onClick={openReview}>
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

/** The idea in three steps, until the visitor starts. */
function HowItWorks({ mode: { testData, deployment } }: { mode: Mode }) {
  return (
    <>
      <ol class="how">
        <li>Your money waits in a Stellar contract, under the name of each package.</li>
        <li>
          An author collects by publishing a version whose number is their Stellar address. The
          contract checks the npm registry's signature on it.
        </li>
        <li>
          After a public delay of {inWords(deployment.claimDelay)}, the money goes to that address.
          If nobody claims it, you take it back after {inWords(deployment.refundPeriod)}.
        </li>
      </ol>
      {!testData && (
        <p class="secondary">
          Experimental: we have not tried yet whether npm accepts and signs such a version number.
          Payments and refunds work on testnet today.
        </p>
      )}
      <CompleteClaimLink />
    </>
  );
}

function Rounding({ split: { roundedUp }, token }: { split: Split; token: Token }) {
  if (roundedUp === 0) return null;
  return (
    <p class="secondary">
      The amount does not divide exactly, so the first {roundedUp === 1 ? "package gets" : `${roundedUp} packages get`}{" "}
      {formatAmount(1n, token)} more{roundedUp === 1 ? "" : " each"}. The total is exact.
    </p>
  );
}

function countPackages(count: number): string {
  return `${count} package${count === 1 ? "" : "s"}`;
}
