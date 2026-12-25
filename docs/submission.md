# Submission text

Ready to paste into DoraHacks, so links are full URLs. Keep it in step with the README.

## Pitch

Pay a public npm package, even if its author never signed up: they collect by publishing a version whose number holds their Stellar address.

## Problem

Many ways to pay an open-source author need the author to act first. Some tools already hold money for people who have not signed up: Drips for a GitHub repository (https://docs.drips.network/get-support/claim-your-repository/), dotkeys for a GitHub account that publishes a plain ed25519 SSH key (https://github.com/a252937166/dotkeys). A package.json lists npm packages, so Bumptip holds money for an npm package name and takes npm's own signature as the proof of who collects. In Tidelift's 2024 survey of more than 400 maintainers, 60% described themselves as unpaid hobbyists (https://dev.to/tidelift/60-of-maintainers-are-still-not-paid-for-their-work-35jo).

## Solution

Drop your package.json and an amount. Bumptip splits it between your public npm packages, up to 35 in one payment, and sets it aside in a Soroban contract, under each package's name. An author collects by publishing a version such as 0.0.0-stellar.1.G... The contract verifies the npm registry's P-256 signature over it with secp256r1_verify, waits for a public delay, then sends the money. If nobody claims a package, its payer can take the money back after 180 days.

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
| Working product | Live app, one-command demo, transactions including refused ones (https://github.com/enzoblain/Bumptip/blob/main/README.md#proof) |
| Innovation | npm's own signature, checked on chain, as the proof of who gets paid (https://github.com/enzoblain/Bumptip/blob/main/soroban/src/npm.rs) |
| Market fit | Pay up to 35 packages of a package.json in one transaction, before their authors sign up (https://github.com/enzoblain/Bumptip/blob/main/README.md#the-problem, https://github.com/enzoblain/Bumptip/blob/main/README.md#similar-projects) |
| Code quality | Contract tests (https://github.com/enzoblain/Bumptip/blob/main/soroban/src/test.rs), CI (https://github.com/enzoblain/Bumptip/blob/main/.github/workflows/ci.yml), contract reference (https://github.com/enzoblain/Bumptip/blob/main/docs/contract.md) |

## Contracts and transactions (Stellar testnet)

- Escrow for real npm claims: CDFDQKIWYDRFBX3B5D2YFRJHPG5MS2WIN6WHCKJIULIV2DOXQLV4MO6P (https://stellar.expert/explorer/testnet/contract/CDFDQKIWYDRFBX3B5D2YFRJHPG5MS2WIN6WHCKJIULIV2DOXQLV4MO6P)
- Escrow for test data, with a fake signer: CABQ6BHEOGPIJZXLWDWC3AXHXBESAMHJB375REUT62PCIYWNZXEBT5KR (https://stellar.expert/explorer/testnet/contract/CABQ6BHEOGPIJZXLWDWC3AXHXBESAMHJB375REUT62PCIYWNZXEBT5KR)
- Signature check, no money: CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ (https://stellar.expert/explorer/testnet/contract/CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ)
- npm's real signature accepted: https://stellar.expert/explorer/testnet/tx/759f6793a32e0499a086f95d07829ac04fb598cceaea861c53bb8ad838ceab3a
- Test data, XLM released to a claimed address: https://stellar.expert/explorer/testnet/tx/407801d10a9820da600386a4649ff9019be47f84c021118684291f4b3281fe31
- Test data, testnet USDC released to a claimed address: https://stellar.expert/explorer/testnet/tx/8796294421aff4727e23f37a75a9eb7c7a286a0513bdbf6b12c5274c47ce2f9d
- Test data, altered address refused: https://stellar.expert/explorer/testnet/tx/16822f3de44d929da47f15d814afcae6e3d299e7855f5ed4ccf2462bf6cc8ede
- Test data, unclaimed money taken back after the refund period: https://stellar.expert/explorer/testnet/tx/b66af87be297485c7a22529712c3ed71ce3b103abb2d28c5ee48043db5046921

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
