import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("./style.css", import.meta.url), "utf8");

test("links that stand alone keep a touch target of 44 px", () => {
  const rule = /\n\.standalone,\ntd > a,\ndd > a,\n\.wallet a,\n\.success a \{([^}]*)\}/.exec(css)?.[1];
  assert.match(rule ?? "", /display: inline-flex;/);
  assert.match(rule ?? "", /min-height: 44px;/);
});

test("the test data banner never hides what gets the focus", () => {
  assert.match(css, /html:has\(\.test-banner\) \{\s*scroll-padding-top: 128px;/);
});
