import { isRecord } from "../../cli/src/core/json.ts";

/** Sites where a project has a public page. Any other host could be made to look like one of them. */
const HOSTS = new Set(["github.com", "gitlab.com", "bitbucket.org", "codeberg.org"]);
/** An owner and a project at least, without anything that needs escaping. */
const PROJECT_PATH = /^(?:\/[\w.~-]+){2,}\/?$/;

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
  if (protocol !== "https:" || username || password || !HOSTS.has(host)) return null;
  if (!PROJECT_PATH.test(pathname)) return null;
  // Written again from what was checked: the search and the fragment are left out.
  return `https://${host}${pathname.replace(/(?:\.git)?\/?$/, "")}`;
}
