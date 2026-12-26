import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";

/** A title that takes the focus when it replaces another view. */
export function FocusedHeading({ children }: { children: ComponentChildren }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <h1 ref={heading} tabIndex={-1}>
      {children}
    </h1>
  );
}
