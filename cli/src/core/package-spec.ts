const PART = "[A-Za-z0-9\\-_.!~*'()]+";
const PACKAGE_NAME = new RegExp(`^(?:@${PART}/(?!\\.)${PART}|(?![._])${PART})$`);
const MAX_NAME_LENGTH = 214;
// Semver's alphabet: enough to rule out anything that could forge the signed text.
const VERSION = /^[0-9A-Za-z.+-]{1,256}$/;

/** A package, and one of its versions when the user named one. */
export interface PackageSpec {
  name: string;
  version: string | null;
}

/** Applies the same name rules as the contract, those of npm for existing packages. */
export function isPackageName(name: string): boolean {
  return name.length <= MAX_NAME_LENGTH && PACKAGE_NAME.test(name);
}

/** Tells whether a text only holds characters that a version number can have. */
export function isVersion(version: string): boolean {
  return VERSION.test(version);
}

/** Reads `name`, `name@version`, `@scope/name` or `@scope/name@version`; null if malformed. */
export function parsePackageSpec(spec: string): PackageSpec | null {
  const separator = spec.indexOf("@", 1);
  const name = separator === -1 ? spec : spec.slice(0, separator);
  const version = separator === -1 ? null : spec.slice(separator + 1);
  if (!isPackageName(name) || (version !== null && !isVersion(version))) return null;
  return { name, version };
}
