/** npm shows a temporary version while it checks a new package, first as `latest`, and leaves it in the list (seen on 2026-12-27). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { REAL } from "./mode.ts";

test("npm's temporary version makes a public package without a claim", async (t) => {
  const asked: string[] = [];
  const manifest = { name: "new-package", version: "0.0.0-stage", dist: { integrity: "", tarball: "", signatures: [] } };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    asked.push(new URL(url).pathname);
    return Response.json(manifest);
  });
  assert.deepEqual(await REAL.findPackage("new-package"), { authorPage: null });
  assert.equal(await REAL.findClaim("new-package"), null);
  assert.deepEqual(asked, ["/new-package/latest", "/new-package/stellar"]);
});
