import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Window } from "happy-dom";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
/** Every style, in the order the browser gets them: happy-dom does not follow `@import`. */
const css = read("./style.css").replace(/@import "(.+)";/g, (_, file: string) => read(file));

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

/** The two values of each colour of the palette, as numbers from 0 to 255. */
const palette = new Map(
  [...css.matchAll(/--([\w-]+): light-dark\(#(\w{6}), #(\w{6})\)/g)].map(([, name, ...themes]) => [
    name!,
    themes.map((hex) => hex.match(/../g)!.map((pair) => Number.parseInt(pair, 16))),
  ]),
);

/** WCAG 2's relative luminance. */
function luminance(color: number[]): number {
  const [red, green, blue] = color
    .map((value) => value / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

const TEXT_PAIRS = [
  ...["text", "text-secondary", "accent", "error", "warning", "success"].flatMap((text) => [
    [text, "canvas"],
    [text, "surface"],
  ]),
  ["on-accent", "accent"],
  ["canvas", "warning"], // The test data banner.
] as const;
for (const [index, theme] of ["light", "dark"].entries()) {
  test(`every text can be read in the ${theme} theme`, () => {
    for (const pair of TEXT_PAIRS) {
      const [dark, light] = pair.map((name) => luminance(palette.get(name)![index]!)).sort((a, b) => a - b);
      const contrast = (light! + 0.05) / (dark! + 0.05);
      assert.ok(contrast >= 4.5, `${pair.join(" on ")} has a contrast of ${contrast.toFixed(2)}`);
    }
  });
}
