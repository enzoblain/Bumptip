import { isRecord } from "../../cli/src/core/json.ts";

/** An owner and a project, then its issues or nothing: any other page could be a file to download. */
const PROJECT = /^(?:\/[\w.~-]+){2}(?:\/issues)?$/;
/** The paths of a project on each known site. Any other host could be made to look like one of them. */
const PROJECT_PATHS = new Map([
  ["github.com", PROJECT],
  ["bitbucket.org", PROJECT],
  ["codeberg.org", PROJECT],
  // Groups can hold groups. `/-/` starts the pages of a project.
  ["gitlab.com", /^(?:\/(?!-\/)[\w.~-]+){2,}?(?:(?:\/-)?\/issues)?$/],
]);

/**
 * Finds where the author of a package can be written to: its issues, else its
 * repository. Returns null when the package gives no link that can be shown.
 *
 * Whoever publishes a package writes these links: none is trusted.
 *
 * @param manifest - a version document of the registry. Its e-mail addresses are never read.
 */
export function findAuthorPage({ bugs, repository }: Record<string, unknown>): string | null {
  return readProjectLink(bugs) ?? readProjectLink(repository);
}

function readProjectLink(field: unknown): string | null {
  const link = isRecord(field) ? field["url"] : field;
  if (typeof link !== "string") return null;
  // npm writes repositories as `git+https://….git`: the same address, for git.
  const address = link.replace(/^git\+(?=https:)/, "");
  if (!URL.canParse(address)) return null;
  const { protocol, username, password, host, pathname } = new URL(address);
  if (protocol !== "https:" || username || password) return null;
  const path = pathname.replace(/(?:\.git)?\/?$/, "");
  if (!PROJECT_PATHS.get(host)?.test(path)) return null;
  // Written again from what was checked: the search and the fragment are left out.
  return `https://${host}${path}`;
}
