import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { explainEscrowError } from "./escrow-errors.ts";

const CONTRACT = readFileSync(new URL("../../../soroban/src/contract_interface.rs", import.meta.url), "utf8");

test("explains every error of the contract", () => {
  const codes = [...CONTRACT.matchAll(/^ {4}\w+ = (88\d\d),$/gm)].map(([, code]) => code);
  assert.equal(codes.length, 14);
  for (const code of codes) {
    const { message } = explainEscrowError(`HostError: Error(Contract, #${code})`);
    assert.match(message, new RegExp(`\\(contract error ${code}\\)$`));
  }
});

test("says which numbers are accepted when one is too large", () => {
  assert.match(explainEscrowError("Error(Contract, #8814)").message, /at most 100 above the claim that stands, and at most 100 for a first claim/);
});

test("reports the first error, not those of the event log", () => {
  const failure = "HostError: Error(Contract, #8810)\n\nEvent log:\n Error(Contract, #13)";
  assert.match(explainEscrowError(failure).message, /delay is not over/);
});

test("explains token, signature and unknown failures", () => {
  assert.match(explainEscrowError("Error(Contract, #13)").message, /trustline/);
  assert.match(explainEscrowError("Error(Contract, #10)").message, /balance is too low.*reserve.*Pay less/);
  assert.match(explainEscrowError("Error(Contract, #14)").message, /no Stellar account.*1 XLM.*create the account.*once at least 1 XLM waits/);
  assert.match(explainEscrowError("Error(Contract, #4242)").message, /token refused.*4242/);
  assert.match(explainEscrowError("Error(Crypto, InvalidInput)").message, /refused the signature/);
  assert.match(explainEscrowError("Error(Budget, ExceededLimit)").message, /Budget, ExceededLimit/);
  assert.match(explainEscrowError("nothing known").message, /stopped the call\. Try again/);
});

test("suggests commands that can be pasted, in the same mode", () => {
  for (const failure of ["Error(Contract, #8808)", "Error(Contract, #8814)", "Error(Contract, #8809)", "Error(Crypto, InvalidInput)"]) {
    const { message } = explainEscrowError(failure);
    assert.doesNotMatch(message, /`bumptip/);
    assert.doesNotMatch(message, /--test-data/);
    assert.match(explainEscrowError(failure, true).message, /`npx --no bumptip [^`]+ --test-data`/);
  }
});
