# Submission text

Ready to paste into DoraHacks. Every statement is backed by the [README](../README.md); keep both in step.

## Pitch

Pay any npm package, even if its author never signed up: they collect by publishing a version whose number is their Stellar address.

## Problem

Paying an open-source author usually starts with the author signing up somewhere. Until then there is nowhere to send the money. In Tidelift's 2024 survey of more than 400 maintainers, 60% described themselves as unpaid hobbyists (https://dev.to/tidelift/60-of-maintainers-are-still-not-paid-for-their-work-35jo).

## Solution

Drop your package.json and an amount. Bumptip splits it between your public npm packages and sets it aside in a Soroban contract, under each package's name. An author collects by publishing a version such as 0.0.0-stellar.1.G... The contract verifies the npm registry's P-256 signature over it with secp256r1_verify, waits for a public delay, then sends the money. Unclaimed money goes back to its payer.

One step has not been tried: whether npm accepts and signs that version. Claims on testnet use test data signed with a fake key.

## Demo

- Live app: https://enzoblain.github.io/Bumptip/
- Code: https://github.com/enzoblain/Bumptip

## How to test

In the browser: open the live app, choose "Use a sample", "Create a throwaway account", "Review payment", then pay. Open "See how it ends: a complete claim, made with test data".

From a terminal, with Node 22.18 or later (about 1 min 40 s, no key or account):

    git clone https://github.com/enzoblain/Bumptip.git && cd Bumptip
    npm ci && npm run demo

It runs on testnet: a real npm signature accepted by a contract, then, with test data, a payment, three refused claims, a claim and a release, with a link to every transaction.

## Criteria and evidence

| Criterion | Evidence |
|---|---|
| Working product | Live app; one-command demo; [transactions, refused ones included](../README.md#proof); contracts on testnet |
| Innovation | npm's own signature, checked on chain, as the proof of who gets paid: [`npm.rs`](../soroban/src/npm.rs) |
| Market fit | Pay a whole package.json in one transaction, before any author signs up: [the problem](../README.md#the-problem) and [similar projects](../README.md#similar-projects) |
| Code quality | [Contract tests](../soroban/src/test.rs), [CI](../.github/workflows/ci.yml), [contract reference](contract.md) |

## Limits

- Publishing a claim version on npm has not been tried; claims use test data.
- The Varial wallet (formerly Freighter) has only been tested with a stand-in.
- Someone has to tell the author.
- A stolen npm account can claim if nobody reacts during the delay, and later payments follow that claim.
- npm can remove a version; whoever sets npm's key in the contract is trusted.
- Testnet only, not audited.

## Optional video (about 2 minutes)

1. 0:00 The pitch, over the pay page.
2. 0:15 "Use a sample": packages listed, skipped ones with their reason.
3. 0:30 Throwaway account, review, pay; open the transaction in the explorer.
4. 0:55 A package page: money waiting, the empty claim timeline. Say: "npm has not been asked to publish such a version yet."
5. 1:10 The complete claim, under the TEST DATA banner: published, submitted, delay, paid.
6. 1:30 In a terminal, `npm run demo` (cut the minute of waiting): open one refused transaction.
7. 1:50 The limits in one sentence, then the live link.
