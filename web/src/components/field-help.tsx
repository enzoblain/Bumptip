import type { ComponentChildren } from "preact";

/** The help under a field, which an error replaces until it is fixed. */
export function FieldHelp({
  id,
  error,
  children,
}: {
  /** For the field's `aria-describedby`. */
  id: string;
  error: string | null | undefined;
  children: ComponentChildren;
}) {
  return (
    <p id={id} class={error ? "error" : "secondary"} role={error ? "alert" : undefined}>
      {error ?? children}
    </p>
  );
}
