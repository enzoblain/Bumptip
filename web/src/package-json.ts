import { isRecord } from "../../cli/src/core/json.ts";
import { isPackageName, parsePackageSpec } from "../../cli/src/core/package-spec.ts";
import { UserError } from "../../cli/src/core/user-error.ts";

/** The largest file that is read, in bytes or in characters. */
export const MAX_LENGTH = 1024 * 1024;
/** What to say of a larger one. */
export const TOO_LARGE = "This file is over 1 MB, too large for a package.json. Choose another one.";
const MAX_SHOWN_NAME = 80;
/** Far more than a project lists, and few enough for a browser to show at once. */
const MAX_DEPENDENCIES = 1000;
/** What a project runs on comes first: only the first packages fit in one payment. */
const SECTIONS = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
  "devDependencies",
] as const;

/** Why a package gets no money. */
export type SkipReason =
  | "invalid-name"
  | "not-registry"
  | "not-public"
  | "unchecked"
  | "not-asked"
  | "left-out"
  | "over-limit";

/** A line of the `package.json` that gets no money. */
export interface Skipped {
  name: string;
  reason: SkipReason;
}

/** The dependencies of a `package.json`, before npm is asked about them. */
export interface Dependencies {
  /** npm packages, each once, in the order they should be paid. */
  names: string[];
  skipped: Skipped[];
}

/**
 * Reads the dependencies of a `package.json`, which can hold anything.
 *
 * @throws UserError if the file cannot be used at all.
 */
export function readDependencies(text: string): Dependencies {
  if (text.trim() === "") throw new UserError("Add a package.json first: paste it, choose a file or use the sample.");
  if (text.length > MAX_LENGTH) throw new UserError(TOO_LARGE);
  let content: unknown;
  try {
    // Some editors start files with an invisible mark that JSON does not allow.
    content = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new UserError("This text is not complete JSON. Paste the whole package.json, from { to }.");
  }
  if (!isRecord(content)) {
    throw new UserError("This JSON is not a package.json. It should start with { and list dependencies.");
  }

  const count = SECTIONS.map((section) => content[section])
    .filter(isRecord)
    .reduce((total, entries) => total + Object.keys(entries).length, 0);
  if (count > MAX_DEPENDENCIES) {
    throw new UserError(
      `This package.json lists ${count.toLocaleString("en")} dependencies, and this page reads ${MAX_DEPENDENCIES.toLocaleString("en")} at most. Remove the ones you will not pay.`,
    );
  }

  const names = new Set<string>();
  const skipped = new Map<string, Skipped>();
  for (const section of SECTIONS) {
    const entries = content[section];
    if (!isRecord(entries)) continue;
    for (const [key, spec] of Object.entries(entries)) {
      const found = readDependency(key, spec);
      if (typeof found === "string") names.add(found);
      else skipped.set(found.name, found);
    }
  }
  if (names.size === 0 && skipped.size === 0) {
    throw new UserError("This package.json lists no dependencies, so there is nobody to pay. Choose another one.");
  }
  return { names: [...names], skipped: [...skipped.values()].filter(({ name }) => !names.has(name)) };
}

/** Returns the npm package a line installs, or why there is none. */
function readDependency(key: string, spec: unknown): string | Skipped {
  if (!isPackageName(key)) return { name: shorten(key), reason: "invalid-name" };
  if (typeof spec !== "string") return { name: key, reason: "not-registry" };
  const wanted = spec.trim();
  // pnpm and Yarn keep the version elsewhere; the package is still npm's.
  if (wanted.startsWith("catalog:")) return key;
  if (wanted.startsWith("npm:")) return readAlias(key, wanted.slice("npm:".length));
  // Paths, addresses, `user/repo` and other protocols: npm does not serve these.
  if (/[:/\\]|^\.|\.(?:tgz|tar|tar\.gz)$/i.test(wanted)) return { name: key, reason: "not-registry" };
  return key;
}

/** `"a": "npm:b@1"` installs `b`, but Yarn also writes `"a": "npm:^1"` for `a` itself. */
function readAlias(key: string, target: string): string | Skipped {
  // Not `parsePackageSpec` alone: a range such as `b@>=1 <2` is no version.
  const separator = target.indexOf("@", 1);
  const name = separator === -1 ? target : target.slice(0, separator);
  if (separator === -1 && (/^[v=]?\d+(?:\.|$)/.test(name) || !parsePackageSpec(name))) return key;
  return isPackageName(name) ? name : { name: key, reason: "invalid-name" };
}

function shorten(name: string): string {
  if (name === "") return "(empty name)";
  return name.length > MAX_SHOWN_NAME ? `${name.slice(0, MAX_SHOWN_NAME)}…` : name;
}
