import { TOKENS, XLM, type Token } from "../../../cli/src/core/deployments.ts";
import { FieldHelp } from "../components/field-help.tsx";
import { isUnderNewAccountMinimum, type Split } from "../payment.ts";

/** Asks how much to pay, and in which token. */
export function AmountFields({
  amount,
  token,
  split,
  error,
  onAmount,
  onToken,
  onLeave,
}: {
  amount: string;
  token: Token;
  /** Null while the amount cannot be shared. */
  split: Split | null;
  error: string | undefined;
  onAmount(amount: string): void;
  onToken(symbol: string): void;
  /** Called when the visitor leaves the amount. */
  onLeave(): void;
}) {
  return (
    <section aria-labelledby="amount-title">
      <h2 id="amount-title">Amount</h2>
      <div class="amount">
        <div class="field">
          <label for="amount">Total to share equally</label>
          <input
            id="amount"
            inputMode="decimal"
            autocomplete="off"
            value={amount}
            aria-invalid={error !== undefined}
            aria-describedby="amount-help"
            onInput={({ currentTarget }) => onAmount(currentTarget.value)}
            onBlur={onLeave}
          />
        </div>
        <div class="field">
          <label for="token">Token</label>
          <select
            id="token"
            value={token.symbol}
            onChange={({ currentTarget }) => onToken(currentTarget.value)}
          >
            {TOKENS.map(({ symbol }) => (
              <option value={symbol}>{symbol}</option>
            ))}
          </select>
        </div>
      </div>
      <FieldHelp id="amount-help" error={error}>
        Testnet {token.symbol}, worth nothing.
        {token !== XLM &&
          ` An author needs a Stellar account with a trustline for ${token.symbol} to collect it.`}
        {token === XLM &&
          split &&
          isUnderNewAccountMinimum(split) &&
          " With less than 1 XLM per package, an author without a Stellar account must create one to collect, or wait until the package has 1 XLM: the network's minimum to open an account."}
      </FieldHelp>
    </section>
  );
}
