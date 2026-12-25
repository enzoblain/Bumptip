import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Window } from "happy-dom";

const css = readFileSync(new URL("./style.css", import.meta.url), "utf8");

/** Applies the app's styles to some HTML, and returns what a selector finds in it. */
function style(html: string, selector: string) {
  // A new page each time: happy-dom remembers what `:has()` matched before.
  const page = new Window();
  const { document } = page;
  document.head.innerHTML = `<style>${css}</style>`;
  document.body.innerHTML = html;
  return page.getComputedStyle(document.querySelector(selector)!);
}

const STANDALONE_LINKS = {
  "a link alone on its line": '<p><a class="standalone" href="#">View on npm</a></p>',
  "a table cell": '<table><tr><td><a href="#">View transaction</a></td></tr></table>',
  "a summary": '<dl class="summary"><dt>From</dt><dd><a href="#">GABC</a></dd></dl>',
  "the wallet panel": '<div class="wallet"><p><a href="#">GABC</a></p></div>',
  "a success notice": '<div class="notice success"><p><a href="#">View transaction</a></p></div>',
};
for (const [place, html] of Object.entries(STANDALONE_LINKS)) {
  test(`a finger can press the link of ${place}`, () => {
    const { display, minHeight } = style(html, "a");
    // The height of an inline element is ignored.
    assert.notEqual(display, "inline");
    assert.ok(parseFloat(minHeight) >= 44, `min-height is ${minHeight}`);
  });
}

test("what gets the focus is not hidden under the test data banner", () => {
  const banner = '<div class="test-banner">TEST DATA</div>';
  assert.equal(style(banner, ".test-banner").position, "sticky");
  assert.ok(parseFloat(style(banner, "html").scrollPaddingTop) > 0);
  assert.ok(!(parseFloat(style("", "html").scrollPaddingTop) > 0));
});
