import type { Loaded } from "../use-load.ts";
import { Notice } from "./notice.tsx";

/** What replaces a block that could not be read. */
export function LoadError({ title, source }: { title: string; source: Loaded<unknown> }) {
  return (
    <Notice tone="error" title={title}>
      <p>{source.error}</p>
      <button type="button" onClick={source.reload}>
        Try again
      </button>
    </Notice>
  );
}

/** Lines in place of a block that is being read. */
export function Skeleton({ lines, label }: { lines: number; label: string }) {
  return (
    <div class="skeleton" role="status">
      <span class="visually-hidden">{label}</span>
      {Array.from({ length: lines }, () => (
        <span />
      ))}
    </div>
  );
}
