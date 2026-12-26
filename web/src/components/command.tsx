import { useState } from "preact/hooks";

/** A command to run in a terminal, with a button that copies it. */
export function Command({ text }: { text: string }) {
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
    <div class="command">
      <code>{text}</code>
      <button type="button" onClick={copy}>
        Copy command
      </button>
      <span role="status">
        {copied === "yes" && "Copied"}
        {copied === "no" && "The browser refused: select the text to copy it"}
      </span>
    </div>
  );
}
