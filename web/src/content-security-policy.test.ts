import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import { build } from "vite";
import { friendbotUrl, NETWORK } from "../../cli/src/core/deployments.ts";
import { NPM_REGISTRY } from "../../cli/src/core/registry.ts";
import { ALICE } from "../test/stubs.tsx";

const PAGE = "https://bumptip.test/Bumptip/index.html";
const root = fileURLToPath(new URL("..", import.meta.url));
const result = await build({ root, logLevel: "silent", build: { write: false } });
if (!("output" in result)) throw new Error("The site is not built as one bundle.");
const html = result.output.find(({ fileName }) => fileName === "index.html");
if (html?.type !== "asset") throw new Error("The build has no index.html.");
const page = new Window({ url: PAGE });
const built = new page.DOMParser().parseFromString(String(html.source), "text/html");

const policies = [...built.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')];
const directives = new Map(
  (policies[0]?.getAttribute("content") ?? "").split(";").map((directive) => {
    const [name = "", ...sources] = directive.trim().split(/\s+/);
    return [name.toLowerCase(), sources];
  }),
);
/** What applies to a kind of request: these two do not fall back to `default-src`. */
const sourcesOf = (name: string) =>
  directives.get(name) ??
  (["base-uri", "form-action"].includes(name) ? ["*"] : (directives.get("default-src") ?? ["*"]));

/** Tells whether the policy lets the page reach a URL, for the kinds of sources a policy can hold. */
function allows(directive: string, target: string): boolean {
  const url = new URL(target, PAGE);
  return sourcesOf(directive).some((source) => {
    if (source === "*") return true;
    if (source === "'none'") return false;
    // `origin` alone would take a `blob:` URL of the page for the page itself.
    if (source === "'self'") return url.protocol === "https:" && url.origin === new URL(PAGE).origin;
    if (source.startsWith("'")) return false; // Allows code, not an address.
    if (/^[\w+.-]+:$/.test(source)) return url.protocol === source;
    const { origin, pathname } = new URL(source);
    const isUnder = pathname.endsWith("/")
      ? url.pathname.startsWith(pathname)
      : url.pathname === pathname;
    return url.origin === origin && isUnder;
  });
}

test("the policy comes before everything it must apply to", () => {
  assert.equal(policies.length, 1);
  assert.ok(policies[0] === built.head.firstElementChild);
});

test("the page can reach the servers it needs, and no other", () => {
  for (const url of [`${NPM_REGISTRY.url}/@babel%2fcore`, friendbotUrl(ALICE), NETWORK.rpcUrl]) {
    assert.ok(allows("connect-src", url), url);
  }
  for (const url of [
    PAGE,
    "https://example.com/",
    "https://registry.npmjs.org.example.com/",
    "http://registry.npmjs.org/",
    "wss://example.com/",
    "data:,",
  ]) {
    assert.ok(!allows("connect-src", url), url);
  }
});

test("everything the page loads is allowed", () => {
  const loaded = [
    ...[...built.querySelectorAll("script")].map((script) => ["script-src", script.getAttribute("src")]),
    ...[...built.querySelectorAll('link[rel="stylesheet"]')].map((link) => ["style-src", link.getAttribute("href")]),
    ...[...built.querySelectorAll('link[rel="icon"]')].map((link) => ["img-src", link.getAttribute("href")]),
  ];
  assert.deepEqual([...new Set(loaded.map(([directive]) => directive))], ["script-src", "style-src", "img-src"]);
  for (const [directive, url] of loaded) {
    assert.ok(url && allows(directive!, url), `${directive} ${url ?? "written in the page"}`);
  }
  assert.ok(!built.querySelector("style, [style]"));
});

test("injected code, styles, frames and forms are refused", () => {
  for (const directive of ["script-src", "style-src"]) {
    // Any quoted source other than 'self' lets some code of the page itself run.
    assert.deepEqual(sourcesOf(directive).filter((source) => source.startsWith("'")), ["'self'"]);
    for (const url of ["https://example.com/injected", "data:text/javascript,", "blob:https://bumptip.test/1"]) {
      assert.ok(!allows(directive, url), `${directive} ${url}`);
    }
  }
  assert.ok(!allows("img-src", "https://example.com/"));
  for (const directive of ["font-src", "media-src", "frame-src", "worker-src", "object-src", "base-uri", "form-action"]) {
    for (const url of [PAGE, "https://example.com/"]) assert.ok(!allows(directive, url), `${directive} ${url}`);
  }
});
