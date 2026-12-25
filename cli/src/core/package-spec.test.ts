import assert from "node:assert/strict";
import { test } from "node:test";
import examples from "../../../contracts/claims.json" with { type: "json" };
import { isPackageName, parsePackageSpec } from "./package-spec.ts";

test("accepts and refuses the same names as the contract", () => {
  for (const name of examples.acceptedPackages) assert.ok(isPackageName(name), name);
  for (const name of examples.refused.packages) assert.ok(!isPackageName(name), name);
  assert.ok(isPackageName("a".repeat(214)));
  assert.ok(!isPackageName("a".repeat(215)));
});

test("separates the name from the version", () => {
  assert.deepEqual(parsePackageSpec("express"), { name: "express", version: null });
  assert.deepEqual(parsePackageSpec("express@5.3.0"), { name: "express", version: "5.3.0" });
  assert.deepEqual(parsePackageSpec("@babel/core"), { name: "@babel/core", version: null });
  assert.deepEqual(parsePackageSpec("@babel/core@8.0.0"), { name: "@babel/core", version: "8.0.0" });
});

test("refuses anything else", () => {
  for (const spec of ["", "@", "express@", "express@5@6", "express@5:sha512-", "a b", "../x", "x@\u001b[2J"]) {
    assert.equal(parsePackageSpec(spec), null, spec);
  }
});
