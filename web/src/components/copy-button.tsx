import { useState } from "preact/hooks";

/** A button that copies a text shown next to it, and says whether the browser did. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };
  return (
    <>
      <button type="button" onClick={copy}>
        {label}
      </button>
      <span role="status">
        {copied === "yes" && "Copied"}
        {copied === "no" && "The browser refused: select the text to copy it"}
      </span>
    </>
  );
}
