import type { ComponentChildren, Ref } from "preact";

/** A message next to what it is about. Errors are announced at once. */
export function Notice({
  tone,
  title,
  children,
  panel,
}: {
  tone: "info" | "success" | "warning" | "error";
  title: string;
  children?: ComponentChildren;
  /** Reaches the message, to give it the focus. */
  panel?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={panel}
      tabIndex={panel ? -1 : undefined}
      class={`notice ${tone}`}
      role={tone === "error" ? "alert" : undefined}
    >
      <p class="notice-title">{title}</p>
      {children}
    </div>
  );
}
