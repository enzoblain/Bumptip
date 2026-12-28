# Bumptip

Pay any public npm package, even if its author never signed up. Whoever can publish the package collects the money, by publishing a version whose number holds their Stellar address.

- Live app, on testnet: https://enzoblain.github.io/Bumptip/
- Code: https://github.com/enzoblain/Bumptip

It worked for real once, on 2026-12-27, with a package of our own: npm accepted and signed such a version (https://www.npmjs.com/package/bumptip-claim-version), and the contract accepted the claim (https://stellar.expert/explorer/testnet/tx/6860ce2db7e0415b3582b1b146ea800d05ba75068c3947c1f16287577c39550d). On 2026-12-28, after the delay of 1 day, the 10 XLM of play money went to the address in the version (https://stellar.expert/explorer/testnet/tx/f699578b74f73a2259a8236764771784f6676325af2f015d082d546566fef347). Not proven yet: a claim by someone else.

## Problem

A package.json lists dozens of packages. To pay their authors, most tools need each author to sign up first. Some already hold money for people who have not: Drips for a GitHub repository, dotkeys for a GitHub account with an SSH key. We found none that does it for an npm package name.

## Solution

Drop your package.json and choose an amount. Bumptip splits it between the public npm packages it lists, up to 35 in one transaction. A Soroban contract keeps the money under each package's name.

To collect, someone who can publish the package publishes a version such as 0.0.0-stellar.1.G... The contract checks the npm registry's P-256 signature on it with secp256r1_verify, waits for a public delay, then the money can be sent to that address. If nobody claims a package, its payer can take the money back after 180 days.

## How to test

In the browser: open the live app, choose "Use a sample", "Create a throwaway account", "Review payment", then pay. Open "See how it ends: a complete claim, made with test data".

From a terminal, with Node 22.18 or later (about 2 minutes, no key or account):

    git clone https://github.com/enzoblain/Bumptip.git && cd Bumptip
    npm ci && npm run demo

It runs on testnet: a real npm signature accepted by a contract, then, with test data, a payment, three refused claims, a claim and a release, with a link to every transaction.

## Working product

Paying works from the live app, with real package names and testnet money. The contract accepted a real claim, signed by npm, of a package of our own, then sent its money after the delay. Refunds, and releases in USDC, work on testnet with test data. Each of these has a public transaction, and so do four refused claims: https://github.com/enzoblain/Bumptip/blob/main/README.md#what-works-with-proof

## Innovation

The new part is the proof: a Soroban contract verifies the npm registry's own signature to decide who collects. The author needs no Bumptip account and adds no file to a repository. On 2026-12-26 we searched for another project that verifies an npm registry signature in a smart contract and found none; a search is not proof. Holding money for someone who has not signed up is not new, and the README compares Bumptip with six projects: https://github.com/enzoblain/Bumptip/blob/main/README.md#similar-projects

Rewards for publishing attract spam: Amazon linked over 150,000 npm packages to tea's in November 2025 (https://aws.amazon.com/blogs/security/amazon-inspector-detects-over-150000-malicious-packages-linked-to-token-farming-campaign). Bumptip pays nothing for publishing or claiming; a payer chooses each name. Look-alike names remain a risk, listed in the README's limits.

Contract code: https://github.com/enzoblain/Bumptip/blob/main/soroban/src/npm.rs

## Market fit

For teams that want to pay their dependencies, and for the people who publish them. Figures read on 2026-12-26:

- Members of the Open Source Pledge "have paid maintainers" $4,360,687 "in the past year" (https://opensourcepledge.com/members/).
- Sentry raised its yearly budget to $1,000,000 in 2026 and sent $495,000 of it to thanks.dev, for the packages it uses (https://blog.sentry.io/another-year-another-1-000-000-to-open-source-maintainers/).
- Of the 300 most downloaded npm packages, 125 (42%) have a "funding" field. We measured it on the npm registry; the README says how. Some of the others may take money elsewhere.
- In Tidelift's 2024 survey of more than 400 maintainers, 60% described themselves as unpaid hobbyists (https://dev.to/tidelift/60-of-maintainers-are-still-not-paid-for-their-work-35jo).

They show a need, not demand for Bumptip: we have no user feedback to show.

## Code quality

The contract, the command line tool, the web app and the scripts have tests, run by CI on every pull request. The contract tests include a real npm signature, altered data, replays and key changes. CI also checks that the code builds to the hash recorded for the deployed escrows, and audits the dependencies.

- Contract tests: https://github.com/enzoblain/Bumptip/tree/main/soroban/src/test
- CI: https://github.com/enzoblain/Bumptip/blob/main/.github/workflows/ci.yml
- Contract reference: https://github.com/enzoblain/Bumptip/blob/main/docs/contract.md

## Contracts and transactions (Stellar testnet)

- Escrow for real npm claims: CCFZOC3TLD2PU53T37JWJZ3NUCL6OG435QXPJ67LSCZDQYSCPKAIOCST (https://stellar.expert/explorer/testnet/contract/CCFZOC3TLD2PU53T37JWJZ3NUCL6OG435QXPJ67LSCZDQYSCPKAIOCST)
- Escrow for test data, with a fake signer: CBJ6A2ISH35GWS2263T5SGBEBFH6G5BDIWUWVCC3P7Q56TRUMMHLU5NF (https://stellar.expert/explorer/testnet/contract/CBJ6A2ISH35GWS2263T5SGBEBFH6G5BDIWUWVCC3P7Q56TRUMMHLU5NF)
- Signature check, no money: CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ (https://stellar.expert/explorer/testnet/contract/CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ)
- Real claim of our own package, accepted: https://stellar.expert/explorer/testnet/tx/6860ce2db7e0415b3582b1b146ea800d05ba75068c3947c1f16287577c39550d
- The 10 XLM paid to it from the live app: https://stellar.expert/explorer/testnet/tx/d810c81362cb9bcb2af7df1b43b895c8af2de2e69f1035729ca2521edb5a575a
- Those 10 XLM released to the address in the version: https://stellar.expert/explorer/testnet/tx/f699578b74f73a2259a8236764771784f6676325af2f015d082d546566fef347
- npm's real signature on express@5.3.0 accepted: https://stellar.expert/explorer/testnet/tx/759f6793a32e0499a086f95d07829ac04fb598cceaea861c53bb8ad838ceab3a
- Test data, XLM released to a claimed address: https://stellar.expert/explorer/testnet/tx/a18dde888994401ff31726336c13c6f17796d05c0b7e0e5dc80c8280214f0974
- Test data, testnet USDC released to a claimed address: https://stellar.expert/explorer/testnet/tx/258867e2a7ca4140c27b79945fee823ea2630f3cb90a6a4167535a0f91d57f7c
- Test data, altered address refused: https://stellar.expert/explorer/testnet/tx/334097cd3e93537af35edce9664582e5e13ee9454455db159a683e91764441b7
- Test data, a claim whose number would have blocked the owner for good, refused: https://stellar.expert/explorer/testnet/tx/d339ae47f379e9ae738ae10520dd9249e72d9f17cd9cc631261b53160261a8d9
- Test data, unclaimed money taken back after the refund period: https://stellar.expert/explorer/testnet/tx/326ff8065620f0c11481e97f171ab79dd90b79f401566ecd26281d6b87a7f2ab

## Limits

- Only one claim is real, of our own package. The others use test data. If npm refused such versions later, new claims would be impossible.
- The Varial wallet (formerly Freighter) was tried by one person, the author, only to connect and pay: https://stellar.expert/explorer/testnet/tx/1ea39297de7fe713bb21bdc4396a2eda03f38f6abab7ca2247d3cadeb75a40fd. Declining a payment in it is tested with a stand-in.
- The app writes a message for the author, but a person still has to find them and send it.
- The proof is the right to publish: any maintainer, or a stolen npm account or token, can claim. One address takes all, and later payments follow that claim until another one replaces it.
- After a theft, the owner can take the claim back for good, because a claim's number can be at most 100 above the one that stands. It can take one publication for each version the thief kept, each within the public delay. Money already sent is lost.
- If a package is removed from npm and someone else gets its name, they could claim what waits.
- Only the packages listed in the package.json are paid, not their own dependencies.
- npm can remove a version; whoever sets npm's key in the contract is trusted.
- Testnet only, not audited.
