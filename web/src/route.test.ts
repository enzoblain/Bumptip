import assert from "node:assert/strict";
import { test } from "node:test";
import examples from "../../contracts/claims.json" with { type: "json" };
import { formatRoute, parseRoute } from "./route.ts";

test("reads back the link of every accepted package name", () => {
  for (const name of examples.acceptedPackages) {
    for (const testData of [false, true]) {
      for (const page of ["package", "fund"] as const) {
        const link = formatRoute({ testData, page, name });
        assert.deepEqual(parseRoute(link), { testData, page, name }, link);
      }
    }
  }
});

test("refuses names npm does not allow", () => {
  for (const name of examples.refused.packages.filter((refused) => refused !== "")) {
    assert.equal(parseRoute(`#/package/${encodeURIComponent(name)}`).page, "unknown", name);
  }
  assert.equal(parseRoute("#/package/%E0%A4%A").page, "unknown");
  assert.equal(parseRoute("#/package/<img src=x>").page, "unknown");
});

test("reads the pages without a name", () => {
  assert.deepEqual(parseRoute(""), { testData: false, page: "fund" });
  assert.deepEqual(parseRoute("#/test-data/"), { testData: true, page: "fund" });
  assert.deepEqual(parseRoute("#/test-data"), { testData: true, page: "fund" });
  assert.deepEqual(parseRoute("#/package"), { testData: false, page: "find" });
  assert.equal(parseRoute("#/elsewhere").page, "unknown");
  assert.equal(parseRoute("#/package/a/b").page, "unknown");
});
