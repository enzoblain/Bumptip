import { TOKENS, type Token } from "../../../cli/src/core/deployments.ts";
import { XLM } from "../payment.ts";

/** Asks how much to pay, and in which token. */
export function AmountFields({
  amount,
  token,
  error,
  onAmount,
  onToken,
  onLeave,
}: {
  amount: string;
  token: Token;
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
      <p id="amount-help" class={error ? "error" : "secondary"} role={error ? "alert" : undefined}>
        {error ??
          (token === XLM
            ? "Testnet XLM, worth nothing."
            : `Testnet ${token.symbol}, worth nothing. An author needs a trustline for ${token.symbol} to collect it; XLM needs none.`)}
      </p>
    </section>
  );
}
