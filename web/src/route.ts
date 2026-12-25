import { isPackageName } from "../../cli/src/core/package-spec.ts";

/** A page of the app. `testData` pages use the contract that trusts a fake key. */
export type Route = { testData: boolean } & (
  | { page: "fund"; name?: string }
  | { page: "find" }
  | { page: "package"; name: string }
  | { page: "unknown" }
);

const TEST_DATA = "test-data";

/**
 * Reads the part of the address after `#`. Pages live there so that links work
 * on a static host, whatever the path of the site.
 */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#?\/?/, "").split("/");
  const testData = parts[0] === TEST_DATA;
  if (testData) parts.shift();
  const [page = "", encoded, ...rest] = parts;
  if (rest.length > 0) return { testData, page: "unknown" };
  if (page === "" && encoded === undefined) return { testData, page: "fund" };
  if (page === "package" && !encoded) return { testData, page: "find" };

  const name = decode(encoded ?? "");
  if (!isPackageName(name)) return { testData, page: "unknown" };
  if (page === "package") return { testData, page: "package", name };
  if (page === "pay") return { testData, page: "fund", name };
  return { testData, page: "unknown" };
}

/** Writes the link to a page. */
export function formatRoute(route: Exclude<Route, { page: "unknown" }>): string {
  const root = route.testData ? `#/${TEST_DATA}/` : "#/";
  if (route.page === "find") return `${root}package`;
  if (route.page === "package") return `${root}package/${encodeURIComponent(route.name)}`;
  return route.name === undefined ? root : `${root}pay/${encodeURIComponent(route.name)}`;
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
}
