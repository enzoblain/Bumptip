import assert from "node:assert/strict";
import { test } from "node:test";
import { findAuthorPage } from "./author-page.ts";

const ISSUES = "https://github.com/expressjs/express/issues";
const REPOSITORY = "git+https://github.com/expressjs/express.git";

test("the issues come first, then the repository, in each form that npm gives", () => {
  assert.equal(findAuthorPage({ bugs: { url: ISSUES }, repository: { url: REPOSITORY } }), ISSUES);
  assert.equal(findAuthorPage({ bugs: ISSUES }), ISSUES);
  for (const repository of [{ type: "git", url: REPOSITORY }, REPOSITORY, "https://github.com/expressjs/express/"]) {
    assert.equal(findAuthorPage({ repository }), "https://github.com/expressjs/express");
  }
  const bugs = { url: "https://github.com/babel/babel/issues?q=is%3Aopen#top" };
  assert.equal(findAuthorPage({ bugs }), "https://github.com/babel/babel/issues");
  // A link that is refused does not hide the good one.
  assert.equal(
    findAuthorPage({ bugs: { url: "http://github.com/a/b" }, repository: "https://gitlab.com/group/team/project" }),
    "https://gitlab.com/group/team/project",
  );
  const issues = "https://gitlab.com/group/team/project/-/issues";
  assert.equal(findAuthorPage({ bugs: issues }), issues);
});

test("a link that is not a project's public page is not shown", () => {
  for (const url of [
    "javascript:alert(1)//github.com/a/b",
    "git+javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "mailto:author@example.com",
    "http://github.com/a/b",
    "git://github.com/a/b.git",
    "git+ssh://git@github.com/a/b.git",
    "https://github.com@evil.example/a/b",
    "https://user:word@github.com/a/b",
    "https://github.com.evil.example/a/b",
    "https://github.com:8443/a/b",
    "https://gіthub.com/a/b", // The first "i" is Cyrillic.
    "https://192.0.2.1/a/b",
    "https://github.com/a/%E2%80%AEb",
    "https://github.com/a",
    "https://github.com/a/b/releases/download/v1/x.exe",
    "https://github.com/a/b/wiki",
    "https://gitlab.com/a/b/-/releases/v1/downloads/x.exe",
    "github:a/b",
    "a/b",
    "",
  ]) {
    assert.equal(findAuthorPage({ bugs: { url }, repository: { url } }), null, url);
  }
  for (const field of [undefined, null, 7, [], {}, { url: 7 }, { email: "author@example.com" }]) {
    assert.equal(findAuthorPage({ bugs: field, repository: field }), null);
  }
});
