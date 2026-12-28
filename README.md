# Bumptip

> Pay any public npm package, even if its author never signed up. Whoever can publish the package collects the money, by publishing a version whose number holds their Stellar address.

**Try it: <https://enzoblain.github.io/Bumptip/>**. No wallet needed: choose *Use a sample*, then *Create a throwaway account*. Stellar testnet only, with play money. Built for **Stellar Hacks: Full Orbit**.

- **For whom:** teams that want to pay the packages in their `package.json` now, and the people who publish those packages.
- **Why Stellar:** a Soroban contract keeps the money and checks npm's signature itself, with the network's built-in `secp256r1_verify`. No server of ours decides who is paid. One transaction pays up to 35 packages.
- **What is new:** the proof. npm signs the versions it publishes, and the contract takes that signature as the right to collect. If nobody claims, the payer takes the money back. On 2026-12-26 we searched for another project that verifies an npm registry signature in a smart contract and found none; a search is not proof.
- **Proven for real:** on 2026-12-27, npm accepted and signed [such a version](https://www.npmjs.com/package/bumptip-claim-version) of a package of our own, and the contract [accepted the claim](https://stellar.expert/explorer/testnet/tx/6860ce2db7e0415b3582b1b146ea800d05ba75068c3947c1f16287577c39550d). One day later, [the money was sent](https://stellar.expert/explorer/testnet/tx/f699578b74f73a2259a8236764771784f6676325af2f015d082d546566fef347) to the address in the version ([every step](docs/npm-spike.md)).
- **Not proven yet:** a claim by anyone else than us. npm could also change its rules.

## Demo

Besides the [live app](https://enzoblain.github.io/Bumptip/), one command runs the whole life of a payment on testnet, with three refused claims and a link to every transaction:

```bash
git clone https://github.com/enzoblain/Bumptip.git && cd Bumptip
npm ci && npm run demo
```

It needs Node 22.18 or later: no key, account, Rust or wallet. It takes about 2 minutes. [docs/testnet.md](docs/testnet.md) details each step.

![Pay page of the web app](docs/images/pay.jpg)
![A complete claim, made with test data](docs/images/claim.jpg)

## What works, with proof

"Real" means data published by npm. "Test data" means a fake registry, a **fake npm key that anyone can use**, and a separate contract. All transactions are on testnet.

| Claim | Data | Proof |
|---|---|---|
| npm publishes and signs a version whose number holds a Stellar address, on a package of our own | Real | [`bumptip-claim-version`](https://www.npmjs.com/package/bumptip-claim-version); to check it: `npx --no bumptip verify bumptip-claim-version` |
| The escrow accepts that claim, with npm's signature, for 10 XLM paid from the live app, and sends them to the address in the version after the delay of 1 day | Real claim, play money | [payment](https://stellar.expert/explorer/testnet/tx/d810c81362cb9bcb2af7df1b43b895c8af2de2e69f1035729ca2521edb5a575a), [claim](https://stellar.expert/explorer/testnet/tx/6860ce2db7e0415b3582b1b146ea800d05ba75068c3947c1f16287577c39550d), [release](https://stellar.expert/explorer/testnet/tx/f699578b74f73a2259a8236764771784f6676325af2f015d082d546566fef347) |
| A Soroban contract accepts npm's real P-256 signature, on `express@5.3.0` (on a separate contract without money, with the same host function as the escrow) | Real | [transaction](https://stellar.expert/explorer/testnet/tx/759f6793a32e0499a086f95d07829ac04fb598cceaea861c53bb8ad838ceab3a), [that contract's source](https://github.com/enzoblain/Bumptip/blob/962be9bdfc9c53b458492ae8cba4d4935774cede/soroban/src/lib.rs), [`npm.rs`](soroban/src/npm.rs) in the escrow |
| One transaction pays four packages from the web app | Real names, play money | [transaction](https://stellar.expert/explorer/testnet/tx/95ded9e6cd00dbc0d9ba1d026ac60b1d798594d2746b2b024472ff0ee9c81296), [`fund`](soroban/src/escrow.rs) |
| A person pays four packages from the live app with the Varial extension 5.55.0, on 2026-12-27 | Real names, play money | two payments of 10 XLM: [first](https://stellar.expert/explorer/testnet/tx/1ea39297de7fe713bb21bdc4396a2eda03f38f6abab7ca2247d3cadeb75a40fd), [second](https://stellar.expert/explorer/testnet/tx/bb53f91cec3902e1d69dd14eff9b1f14eecdc29a2811636e373c102d3edaec47) |
| A claim records the address in the version | Test data | [transaction](https://stellar.expert/explorer/testnet/tx/620bd28267ebbef61c440f4da5b9bcdb268eba7ff04f99848b88df4f43a151d4) |
| After the delay, a transaction that anyone can send brings the money to an address that had no account before | Test data | [transaction](https://stellar.expert/explorer/testnet/tx/a18dde888994401ff31726336c13c6f17796d05c0b7e0e5dc80c8280214f0974), [the check](scripts/demo/run.ts) |
| A claimed address receives testnet USDC | Test data | [transaction](https://stellar.expert/explorer/testnet/tx/258867e2a7ca4140c27b79945fee823ea2630f3cb90a6a4167535a0f91d57f7c) |
| Refused: the address in the version was replaced | Test data | [failed transaction](https://stellar.expert/explorer/testnet/tx/334097cd3e93537af35edce9664582e5e13ee9454455db159a683e91764441b7) |
| Refused: the signature is for another package | Test data | [failed transaction](https://stellar.expert/explorer/testnet/tx/c37195ed93837d5f4316f9fa0996f531c3d2ee5debc2a8d80c40dbb9695c06af) |
| Refused: the same claim sent again | Test data | [failed transaction](https://stellar.expert/explorer/testnet/tx/c5daf2c725f8e53130f660125f624d2960ee431a510de399a98960f23a22313f) |
| Refused: the largest number there is, sent after claim 1 to block the owner for good | Test data | [failed transaction](https://stellar.expert/explorer/testnet/tx/d339ae47f379e9ae738ae10520dd9249e72d9f17cd9cc631261b53160261a8d9), [the rule](docs/contract.md#claim-numbers) |
| A payer takes back money paid to a package nobody claimed, after the refund period (5 minutes on the test contract) | Test data | [payment](https://stellar.expert/explorer/testnet/tx/bb07ba8b79695c20f24f0b1baaf7b617aae3771cb26d6848c09fed541d00fb67), [refund](https://stellar.expert/explorer/testnet/tx/326ff8065620f0c11481e97f171ab79dd90b79f401566ecd26281d6b87a7f2ab), [`refund`](soroban/src/escrow.rs) |
| The contract's rules are unit tested, with a real npm signature among the cases | Both | [contract tests](soroban/src/test), run by [CI](.github/workflows/ci.yml) |
| The web app and the CLI check signatures with the same code | | [`signature.ts`](cli/src/core/signature.ts) |

A refused transaction shows as "Failed" in the explorer, without the reason. `npm run demo` makes the first three again and prints their reasons ([how refusals are proven](docs/testnet.md#how-refusals-are-proven)).

## The problem

Companies do pay for open source, but the money often waits for the author to act.

- **Payers exist.** Members of the [Open Source Pledge](https://opensourcepledge.com/members/) "have paid maintainers" $4,360,687 "in the past year". Sentry, one of them, [raised its yearly budget to $1,000,000](https://blog.sentry.io/another-year-another-1-000-000-to-open-source-maintainers/) in 2026 and sent $495,000 of it to thanks.dev, for the packages it uses. Its list of recipients grows "as more maintainers accept our sponsorships".
- **Many packages do not say how to pay them.** Of the 300 most downloaded npm packages, 125 (42%) have a [`funding` field](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#funding). We read the `latest` version of the first 300 names of [`npm-high-impact` 1.14.0](https://unpkg.com/npm-high-impact@1.14.0/lib/top-download.js) on the npm registry. Some of the others may take money elsewhere.
- **Many authors are unpaid.** In Tidelift's 2024 survey of more than 400 maintainers, [60% described themselves as unpaid hobbyists](https://dev.to/tidelift/60-of-maintainers-are-still-not-paid-for-their-work-35jo); 44% would appreciate being paid.

Figures read on 2026-12-26. They show a need, not demand for Bumptip: we have no user feedback to show.

## The solution

1. Drop a `package.json` in the web app and choose an amount. It is split between the public npm packages the file lists, up to 35, and sent in one transaction. The packages left out are shown with the reason. The page of each unclaimed package then has a message to copy for its author.
2. The money waits in a Soroban contract, under each package's name.
3. Someone who can publish the package, normally its author, publishes a small version, `0.0.0-stellar.<n>.<address>`, under a separate tag.
4. Anyone brings npm's signature on it to the contract. After a public delay, anyone can then send the money to that address. If nobody claims the package, its payer can take the money back after 180 days.

## How it works

```mermaid
sequenceDiagram
    actor Payer
    actor Author
    participant npm
    participant Escrow as Escrow contract
    Payer->>Escrow: fund(package, amount)
    Author->>npm: publish 0.0.0-stellar.n.address
    npm-->>Author: signature over name@version:integrity
    Note over Author,Escrow: anyone can carry the signature
    Author->>Escrow: claim(package, version, integrity, signature)
    Escrow->>Escrow: check with npm's key, start the delay
    Payer-->>Escrow: refund, if the claim looks wrong
    Escrow->>Author: release, after the delay
```

A claim stands until a larger `n`, by at most 100, replaces it: one publication is enough for later payments, and a thief cannot take the last number there is ([why](docs/contract.md#claim-numbers)). [docs/contract.md](docs/contract.md) gives every function, error and rule.

The [web app](web/src/app.tsx) is a static site that reads npm and Stellar from the browser. The [`bumptip` command](cli/src/main.ts) verifies, claims and releases ([docs/cli.md](docs/cli.md)).

## Built with Stellar

- **Soroban**: the [escrow contract](soroban/src/escrow.rs) holds the money and verifies the npm registry's signature with the host function `secp256r1_verify` ([`npm.rs`](soroban/src/npm.rs)).
- **Stellar asset contracts**: payments go through the token interface. The app offers XLM and testnet USDC ([`deployments.json`](contracts/deployments.json)).
- **Stellar SDK**: [`escrow.ts`](cli/src/core/escrow.ts) prepares the calls and [`transactions.ts`](cli/src/core/transactions.ts) sends and follows them, for both the CLI and the web app.
- **Varial**, the wallet formerly called Freighter: [`wallet.ts`](web/src/wallet.ts). The app can also create a throwaway testnet account.

## Contracts

On Stellar **testnet**, recorded in [`contracts/deployments.json`](contracts/deployments.json).

| Contract | Trusted key | Claim delay / refund period |
|---|---|---|
| Escrow, the default: [`CCFZOC3TLD2PU53T37JWJZ3NUCL6OG435QXPJ67LSCZDQYSCPKAIOCST`](https://stellar.expert/explorer/testnet/contract/CCFZOC3TLD2PU53T37JWJZ3NUCL6OG435QXPJ67LSCZDQYSCPKAIOCST) ([deployment](https://stellar.expert/explorer/testnet/tx/d589a0a8420f6970af1173b7192f556bcf3a69502910356253b733968d670957)) | npm's real key | 1 day / 180 days |
| Escrow for test data: [`CBJ6A2ISH35GWS2263T5SGBEBFH6G5BDIWUWVCC3P7Q56TRUMMHLU5NF`](https://stellar.expert/explorer/testnet/contract/CBJ6A2ISH35GWS2263T5SGBEBFH6G5BDIWUWVCC3P7Q56TRUMMHLU5NF) ([deployment](https://stellar.expert/explorer/testnet/tx/23400e8fb6233fa41931a4865024b8c5cd3d5abf228eec60618391ae18acba3a)) | a fake key | 1 minute / 5 minutes |
| Signature check, holds no money ([source](https://github.com/enzoblain/Bumptip/blob/962be9bdfc9c53b458492ae8cba4d4935774cede/soroban/src/lib.rs)): [`CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ`](https://stellar.expert/explorer/testnet/contract/CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ) | | |

Both escrows run the code of this repository: [how to check it](docs/testnet.md#the-code-on-testnet). The contracts are [kept by testnet until 2027-06-24](docs/testnet.md#until-when-the-contracts-last), unless testnet is reset.

## What is simulated, and what is not proven yet

- **One claim is real, and it is ours.** Its money was released on 2026-12-28. Nobody else has tried, and npm could refuse such versions later: new claims would then be impossible.
- **The other claims use test data**: a fake registry signed with a public fake key ([`registry.ts`](cli/test-registry/registry.ts)). The web app shows it under a permanent "TEST DATA" banner.
- **The Varial extension was tried by one person, the author**, only to connect and pay. Declining a payment, or changing network or account in the extension, is tested with a stand-in ([`wallet.test.ts`](web/src/wallet.test.ts)).
- All money is testnet play money. The contract has not been audited.

## Limits

- **Bumptip does not notify authors.** The app writes a message for the author of an unclaimed package; a person still has to find them and send it.
- **The proof is the right to publish, not authorship.** Any maintainer can claim, and so can a stolen account or token: in 2025 the Shai-Hulud worm [compromised over 500 npm packages](https://www.cisa.gov/news-events/alerts/2025/09/23/widespread-supply-chain-compromise-impacting-npm-ecosystem). Nothing is split between maintainers: one address takes all, unless a claim with a larger number replaces it before the money leaves.
- **A stolen claim lasts until the owner replaces it.** Payers can leave during the delay, only for claims that arrive after their payment. Once only the owner can publish, they [take the claim back for good](docs/contract.md#take-a-claim-back), but it can take one publication for each version the thief kept, each within the delay, and some versions can be hidden. Money already sent is lost, and so is what is paid while the thief's claim has its delay over. The app shows a standing claim before asking for money.
- **Look-alike names are paid like any other.** tea's rewards [drew over 150,000 spam packages](https://aws.amazon.com/blogs/security/amazon-inspector-detects-over-150000-malicious-packages-linked-to-token-farming-campaign) to npm (Amazon, 2025-11-13). Here publishing or claiming earns nothing by itself: money only goes to a name that a payer chose. But whoever publishes a misspelled name, or gets a useless package into a `package.json`, can collect what is paid to it, and the app gives no warning.
- **A package name can change hands.** npm lets some owners [remove their packages](https://docs.npmjs.com/policies/unpublish), and gives names ["on a first-come, first-served basis"](https://docs.npmjs.com/policies/disputes): whoever gets the name could claim what waits.
- **Only the packages listed in the `package.json` are paid**, not their own dependencies, and 35 at most in one payment, a network limit.
- **The testnet delay of 1 day is short.** A mainnet deployment should use 7 days or more.
- **npm controls the registry.** It [may remove content](https://docs.npmjs.com/policies/open-source-terms), and could refuse or stop signing such versions.
- **Whoever sets npm's key is trusted.** The contract's admin can announce a new key. After two public delays, they could collect what waits with false claims. They cannot move money otherwise, nor change the code.
- **A token's issuer can freeze or claw back** what the contract holds in that token.
- **An address that cannot receive a token** (no USDC trustline, for example) blocks its release until fixed.
- **An XLM share under 1 XLM may have to wait.** The network opens an account only with two base reserves, 1 XLM in all. An author without an account must create one, or wait until 1 XLM is there.
- **Collecting is done from the command line**: the web page only shows the commands.
- **Without HTTPS or site data, the app cannot always stop a payment from being sent twice** ([details](docs/limits.md#two-browser-tabs)).
- **Two small pieces of cryptography are written by hand**, reviewed by no cryptographer, and **two known advisories remain in the Rust test dependencies**, outside the deployed contract ([details](docs/limits.md#cryptography-written-by-hand)).
- **Past activity is short-lived**: Stellar servers keep events for a few days.

[docs/contract.md](docs/contract.md#who-is-trusted) says who is trusted with what.

## Similar projects

Holding money for someone who has not signed up is not new. The npm signature as proof is what we found nowhere else.

| Project | What it already does | What Bumptip does differently |
|---|---|---|
| [dotkeys](https://github.com/a252937166/dotkeys#readme), same hackathon | Holds money on Stellar for a GitHub account that publishes a plain ed25519 SSH key; the recipient signs with that key | Pays an npm package name, without an SSH key; unclaimed money can be taken back |
| [Drips](https://docs.drips.network/get-support/claim-your-repository/) | Funds a GitHub repository before its maintainers claim it, with a `FUNDING.json` holding an Ethereum address. Since January 2026 its [Stellar Wave](https://www.drips.network/wave/stellar) also rewards contributors to Stellar's open source, in [USDC on Stellar](https://docs.drips.network/wave/withdrawing-rewards) | Pays an npm package name, without a repository file |
| [Liberapay](https://liberapay.com/about/faq) | Takes pledges to an account on another platform, such as GitHub; whoever controls that account can claim them | The money is already in the contract, under a package name |
| [thanks.dev](https://thanks.dev/) | Scans a dependency tree to fund it; maintainers register to become eligible | Money can wait before anyone registers; only listed packages are paid |
| [tea](https://docs.tea.xyz/tea/i-want-to.../begin-earning-tea-and-interact-with-the-protocol/registering-an-oss-project) | The maintainer registers the project and commits a `tea.yaml` | Money can wait before the author registers anywhere |
| [GitHub Sponsors](https://docs.github.com/en/sponsors/receiving-sponsorships-through-github-sponsors/setting-up-github-sponsors-for-your-personal-account) | The developer signs up, gives bank and tax information and is approved | Money can wait before the author does anything |

## Getting started

Prerequisites: Node.js 22.18 or later. To build or test the contract: Rust 1.97.1 with the `wasm32v1-none` target (with [rustup](https://rustup.rs), `rustup toolchain install` in `soroban/` installs both), and the [stellar CLI](https://developers.stellar.org/docs/tools/cli) 28.1.

```bash
npm ci
npm run dev                            # web app on http://localhost:5173
npm run demo                           # the whole life of a payment on testnet
npx --no bumptip verify express@5.3.0  # check the npm signature of any version
npm run build                          # build the contract
npm test                               # CLI, scripts, web app and contract tests
```

`npm run build:web` writes the static site to `web/dist`. Each push to `main` that passes CI publishes it on GitHub Pages ([`pages.yml`](.github/workflows/pages.yml)). [docs/cli.md](docs/cli.md) shows how to claim a package's money and how to rehearse a claim with test data.

## Project structure

```
soroban/     Soroban escrow contract
cli/         The `bumptip` command, and a fake npm registry for test data
web/         Web app: pay a package.json, follow a claim, take money back
contracts/   Testnet deployments, shared example data, and a recorded claim
scripts/     Testnet demo, contract lifetimes, and the npm package that will try a claim
docs/        Contract reference, CLI, testnet guide, npm spike, submission text
```

## Roadmap

Publish [a small package and its claim](docs/npm-spike.md), try more wallets, and lengthen the claim delay before any mainnet use. Tasks: [docs/roadmap.md](docs/roadmap.md).

## Team

[enzoblain](https://github.com/enzoblain)

## License

[Apache License 2.0](LICENSE)
