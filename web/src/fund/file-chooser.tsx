import { useRef, useState } from "preact/hooks";
import { FieldHelp } from "../components/field-help.tsx";
import { explain } from "../explain.ts";
import { MAX_LENGTH, readDependencies, TOO_LARGE, type Dependencies } from "../package-json.ts";

/** Lets the visitor paste, drop or choose a `package.json`. */
export function FileChooser({
  text,
  sample,
  onInput,
  onRead,
}: {
  text: string;
  sample: string;
  /** Called with everything the visitor types or opens. */
  onInput(text: string): void;
  onRead(dependencies: Dependencies): void;
}) {
  const [error, setError] = useState<string>();
  const fileInput = useRef<HTMLInputElement>(null);

  const readFile = (content: string) => {
    onInput(content);
    try {
      onRead(readDependencies(content));
    } catch (failure) {
      setError(explain(failure));
      document.getElementById("package-json")?.focus();
    }
  };
  const openFile = async (file: File | undefined) => {
    if (!file) return;
    // Not read at all when it is too large: it could be anything.
    if (file.size > MAX_LENGTH) {
      setError(TOO_LARGE);
      return;
    }
    let content: string;
    try {
      content = await file.text();
    } catch {
      // Moved, deleted or protected since it was chosen, or a folder.
      setError("This file could not be read. Choose it again or paste it.");
      return;
    }
    readFile(content);
  };

  return (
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
        <FieldHelp id="package-json-help" error={error}>
          Paste it, drop the file here or choose it. It stays in your browser: only package names are
          sent, to npm and to Stellar.
        </FieldHelp>
        <textarea
          id="package-json"
          rows={5}
          spellcheck={false}
          autocomplete="off"
          value={text}
          placeholder={'{ "dependencies": { "express": "^5.3.0" } }'}
          aria-invalid={error !== undefined}
          aria-describedby="package-json-help"
          onInput={({ currentTarget }) => {
            onInput(currentTarget.value);
            setError(undefined);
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
        <button type="button" onClick={() => readFile(sample)}>
          Use a sample
        </button>
        <button type="button" class="primary" onClick={() => readFile(text)}>
          List packages
        </button>
      </div>
    </section>
  );
}
