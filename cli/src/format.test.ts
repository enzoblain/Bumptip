import assert from "node:assert/strict";
import { test } from "node:test";
import { formatAmount, formatDuration, quote } from "./format.ts";

test("writes amounts without losing digits", () => {
  const token = { symbol: "XLM", contractId: "", decimals: 7 };
  assert.equal(formatAmount(40_000_000n, token), "4 XLM");
  assert.equal(formatAmount(1n, token), "0.0000001 XLM");
  assert.equal(formatAmount(9_007_199_254_740_993n, token), "900719925.4740993 XLM");
});

test("writes durations with two units", () => {
  assert.equal(formatDuration(604_799), "6 d 23 h");
  assert.equal(formatDuration(3600), "1 h");
  assert.equal(formatDuration(61), "1 min 1 s");
  assert.equal(formatDuration(0), "0 s");
});

test("quotes old package names that a shell would read", () => {
  assert.equal(quote("@babel/core@8.0.0"), "@babel/core@8.0.0");
  assert.equal(quote("old(name)!"), "'old(name)!'");
  assert.equal(quote("it's"), "'it'\\''s'");
});
