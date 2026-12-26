import { useState } from "preact/hooks";
import type { Token } from "../../../cli/src/core/deployments.ts";
import { explain } from "../explain.ts";
import { parseAmount, splitAmount, type Split } from "../payment.ts";

/** What the form asks for now. */
export interface PaymentForm {
  /** As it was typed. */
  amount: string;
  token: Token;
  packages: string[];
}

/**
 * Reads the amount as it was typed, and shares it.
 *
 * @throws UserError if it cannot be paid.
 */
export function readForm(form: PaymentForm): { amount: bigint; split: Split } {
  const amount = parseAmount(form.amount, form.token);
  return { amount, split: splitAmount(amount, form.packages, form.token) };
}

/** Says what stops the form from being reviewed, next to the field or the action concerned. */
export function useFormCheck(form: PaymentForm) {
  const [errors, setErrors] = useState<{ amount?: string; review?: string }>({});

  const preview = (() => {
    try {
      return readForm(form).split;
    } catch {
      return null;
    }
  })();

  const validateAmount = () => {
    try {
      readForm(form);
      setErrors((current) => ({ ...current, amount: undefined }));
      return true;
    } catch (error) {
      setErrors((current) => ({ ...current, amount: explain(error) }));
      return false;
    }
  };

  return {
    /** How the form's amount is shared, or null while it cannot be. */
    preview,
    errors,
    setErrors,
    validateAmount,
  };
}
