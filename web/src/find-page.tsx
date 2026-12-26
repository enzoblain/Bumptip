import { useState } from "preact/hooks";
import { isPackageName } from "../../cli/src/core/package-spec.ts";
import { FieldHelp } from "./components/field-help.tsx";
import type { Mode } from "./mode.ts";
import { formatRoute } from "./route.ts";

/** Asks for a package and opens its page. */
export function FindPage({ mode: { testData } }: { mode: Mode }) {
  const [name, setName] = useState(testData ? "bumptip-example" : "");
  const [error, setError] = useState<string | null>(null);

  const validate = () => {
    const valid = isPackageName(name.trim());
    setError(valid ? null : "Enter a package name as npm writes it, such as express or @babel/core.");
    return valid;
  };
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (validate()) location.hash = formatRoute({ testData, page: "package", name: name.trim() });
    else document.getElementById("package-name")?.focus();
  };
  return (
    <>
      <h1>Find a package</h1>
      <p>See the money that waits for it, who claimed it, and what you can take back.</p>
      <form onSubmit={submit} noValidate>
        <div class="field">
          <label for="package-name">Package name</label>
          <input
            id="package-name"
            value={name}
            placeholder="express"
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            aria-invalid={error !== null}
            aria-describedby="package-name-help"
            onInput={({ currentTarget }) => {
              setName(currentTarget.value);
              setError(null);
            }}
            onBlur={() => name.trim() !== "" && validate()}
          />
          <FieldHelp id="package-name-help" error={error}>
            With its scope if it has one, such as @babel/core.
          </FieldHelp>
        </div>
        <button type="submit" class="primary">
          Show package
        </button>
      </form>
    </>
  );
}
