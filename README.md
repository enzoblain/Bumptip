# Bumptip

> Pay a public npm package, even if its author never signed up: they collect by publishing a version whose number holds their Stellar address.

Built for **Stellar Hacks: Full Orbit**. Stellar testnet only.

> **Not tried yet:** publishing such a version on npm. We do not know whether npm accepts and signs it ([docs/npm-spike.md](docs/npm-spike.md)). The claims we have made on testnet use test data signed with a fake key.

## Demo

**Live app: <https://enzoblain.github.io/Bumptip/>**. No wallet needed: choose *Use a sample*, then *Create a throwaway account*.

Or run the whole life of a payment on testnet, with three refused claims and a link to every transaction:

```bash
git clone https://github.com/enzoblain/Bumptip.git && cd Bumptip
npm ci && npm run demo
```

It needs Node 22.18 or later and a network connection: no key, account, Rust or wallet. The demo takes about 2 minutes, 1 minute of which is the public delay of the test contract. [docs/testnet.md](docs/testnet.md) details each step.

![Pay page of the web app](docs/images/pay.jpg)
![A complete claim, made with test data](docs/images/claim.jpg)

## Proof

"Real" means data published by npm. "Test data" means a fake registry, a **fake npm key that anyone can use**, and a separate contract. All transactions are on testnet.

| Claim | Data | Proof |
|---|---|---|
| A Soroban contract accepts npm's real P-256 signature, on `express@5.3.0` (on a separate contract without money, with the same host function as the escrow) | Real | [transaction](https://stellar.expert/explorer/testnet/tx/759f6793a32e0499a086f95d07829ac04fb598cceaea861c53bb8ad838ceab3a), [that contract's source](https://github.com/enzoblain/Bumptip/blob/962be9bdfc9c53b458492ae8cba4d4935774cede/soroban/src/lib.rs), [`npm.rs`](soroban/src/npm.rs) in the escrow |
| One transaction pays four packages from the live app | Real names, play money | [transaction](https://stellar.expert/explorer/testnet/tx/5ef969058bfcfd81df083af04749bad83fe8240905a12a721dbf292f5308fae5), [`fund`](soroban/src/escrow.rs) |
| A claim records the author's address | Test data | [transaction](https://stellar.expert/explorer/testnet/tx/3a78538ceb60284ccc30e92342174b10e9d16f69b37e2369f676728318098337) |
| After the delay the money reaches an address that had no account before | Test data | [transaction](https://stellar.expert/explorer/testnet/tx/407801d10a9820da600386a4649ff9019be47f84c021118684291f4b3281fe31), [the check](scripts/demo/run.ts) |
| A claimed address receives testnet USDC | Test data | [transaction](https://stellar.expert/explorer/testnet/tx/8796294421aff4727e23f37a75a9eb7c7a286a0513bdbf6b12c5274c47ce2f9d) |
| Refused: the address in the version was replaced | Test data | [failed transaction](https://stellar.expert/explorer/testnet/tx/16822f3de44d929da47f15d814afcae6e3d299e7855f5ed4ccf2462bf6cc8ede) |
| Refused: the signature is for another package | Test data | [failed transaction](https://stellar.expert/explorer/testnet/tx/1e3826a8a9f508f5b2e83bb7838e5e09193bb99c2460dc5ccdb638f4940637d3) |
| Refused: the same claim sent again | Test data | [failed transaction](https://stellar.expert/explorer/testnet/tx/8e0584ba2af03ed92e86bcca49d57488851ceb35fc40c6fcc7baba5c96a94c2e) |
| A payer takes back money paid to a package nobody claimed, after the refund period (5 minutes on the test contract) | Test data | [payment](https://stellar.expert/explorer/testnet/tx/d424a2f167f6dc45ae43be45916003b75f48f1bcfe56b225518285f26a463e9d), [refund](https://stellar.expert/explorer/testnet/tx/b66af87be297485c7a22529712c3ed71ce3b103abb2d28c5ee48043db5046921), [`refund`](soroban/src/escrow.rs) |
| The contract's rules are unit tested, with a real npm signature among the cases | Both | [contract tests](soroban/src/test), run by [CI](.github/workflows/ci.yml) |
| The web app and the CLI check signatures with the same code | | [`signature.ts`](cli/src/core/signature.ts) |

A refused transaction shows as "Failed" in the explorer, without the reason. The reason is in the Stellar server's logs, kept about 7 days: the failed transactions above stay, and `npm run demo` makes fresh ones with their reasons ([how refusals are proven](docs/testnet.md#how-refusals-are-proven)).

## The problem

Many ways to pay an open-source author need the author to act first: GitHub Sponsors, for example, asks for [bank and tax information and an approval](https://docs.github.com/en/sponsors/receiving-sponsorships-through-github-sponsors/setting-up-github-sponsors-for-your-personal-account). Some tools already hold money for people who have not signed up: [Drips](https://docs.drips.network/get-support/claim-your-repository/) for a GitHub repository, [dotkeys](https://github.com/a252937166/dotkeys#readme) for a GitHub account that publishes a plain ed25519 SSH key. Bumptip does it for an **npm package name**, the thing a `package.json` lists, and takes npm's own signature as the proof of who collects. In Tidelift's 2024 survey of more than 400 maintainers, [60% described themselves as unpaid hobbyists](https://dev.to/tidelift/60-of-maintainers-are-still-not-paid-for-their-work-35jo).

Bumptip is for:

- **teams and developers** who want to pay the packages in their `package.json` now, without waiting for each author;
- **authors of npm packages**, who collect with what they already have: the right to publish their package, and a Stellar address.

## The solution

1. Drop a `package.json` in the web app and choose an amount. It is split between the public npm packages and sent in one transaction, for up to 35 packages. The others are listed with the reason.
2. The money waits in a Soroban contract, under each package's name.
3. The author publishes a small version, `0.0.0-stellar.<n>.<address>`, under a separate tag.
4. Anyone brings npm's signature on it to the contract. After a public delay, the money goes to that address. If nobody claims the package, its payer can take the money back after 180 days.

## How it works

```mermaid
sequenceDiagram
    actor Payer
    actor Author
    participant npm
    participant Escrow as Escrow contract
    Payer->>Escrow: fund(package, amount)
    Author->>npm: publish 0.0.0-stellar.n.address (not tried yet)
    npm-->>Author: signature over name@version:integrity
    Note over Author,Escrow: anyone can carry the signature
    Author->>Escrow: claim(package, version, integrity, signature)
    Escrow->>Escrow: check with npm's key, start the delay
    Payer-->>Escrow: refund, if the claim looks wrong
    Escrow->>Author: release, after the delay
```

A claim stands until a larger `n` replaces it: one publication is enough for later payments. [docs/contract.md](docs/contract.md) gives every function, error and rule.

Bumptip runs no server of its own. The [web app](web/src/app.tsx) is a static site that reads npm and Stellar from the browser. The [`bumptip` command](cli/src/main.ts) verifies, claims and releases ([docs/cli.md](docs/cli.md)).

## Built with Stellar

- **Soroban**: the [escrow contract](soroban/src/escrow.rs) holds the money and verifies the npm registry's signature with the host function `secp256r1_verify` ([`npm.rs`](soroban/src/npm.rs)).
- **Stellar asset contracts**: payments go through the token interface. The app offers XLM and testnet USDC ([`deployments.json`](contracts/deployments.json)).
- **Stellar SDK**: [`escrow.ts`](cli/src/core/escrow.ts) prepares the calls and [`transactions.ts`](cli/src/core/transactions.ts) sends and follows them, for both the CLI and the web app.
- **Varial**, the wallet formerly called Freighter: [`wallet.ts`](web/src/wallet.ts). The app can also create a throwaway testnet account.

## Contracts

Network: Stellar **testnet** (`Test SDF Network ; September 2015`). Recorded in [`contracts/deployments.json`](contracts/deployments.json).

| Contract | Trusted key | Claim delay / refund period |
|---|---|---|
| Escrow, the default: [`CDFDQKIWYDRFBX3B5D2YFRJHPG5MS2WIN6WHCKJIULIV2DOXQLV4MO6P`](https://stellar.expert/explorer/testnet/contract/CDFDQKIWYDRFBX3B5D2YFRJHPG5MS2WIN6WHCKJIULIV2DOXQLV4MO6P) ([deployment](https://stellar.expert/explorer/testnet/tx/ca328a745f14eb829c26c70335c708c78e833800b4822e6d48d41893dd6673f6)) | npm's real key | 1 day / 180 days |
| Escrow for test data: [`CABQ6BHEOGPIJZXLWDWC3AXHXBESAMHJB375REUT62PCIYWNZXEBT5KR`](https://stellar.expert/explorer/testnet/contract/CABQ6BHEOGPIJZXLWDWC3AXHXBESAMHJB375REUT62PCIYWNZXEBT5KR) ([deployment](https://stellar.expert/explorer/testnet/tx/0f761f5fbaafc60956f8916131c7f618c1c3de494c324131b4075c78e3ec15e9)) | a fake key | 1 minute / 5 minutes |
| Signature check, holds no money ([source](https://github.com/enzoblain/Bumptip/blob/962be9bdfc9c53b458492ae8cba4d4935774cede/soroban/src/lib.rs)): [`CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ`](https://stellar.expert/explorer/testnet/contract/CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ) | | |

The signature check is a build of commit 962be9b (hash `36d36d5d…14c2`). Both escrows run the code of this repository: `npm run build` (stellar CLI 28.1.0, and Rust 1.97.1, pinned in [`rust-toolchain.toml`](soroban/rust-toolchain.toml)) gives the Wasm hash `f93170b5…1c49` recorded in [`deployments.json`](contracts/deployments.json), on macOS (arm64) and on Linux (x86-64), where [CI](.github/workflows/ci.yml) checks it. Another Rust version gives another hash. CI does not read testnet; `stellar contract fetch --network testnet --id <contract>` returned a file with that SHA-256 on 2026-12-26. The contracts are [kept by testnet until 2027-06-23](docs/testnet.md#until-when-the-contracts-last), unless testnet is reset.

## What is simulated, and what has not been tried

- **npm has not been asked to publish a claim version.** `npm publish --dry-run` accepts the format, and nothing more is known. If the registry refuses it or does not sign it, the design does not work. [docs/npm-spike.md](docs/npm-spike.md) is the test that remains.
- **Claims use test data**: a fake registry signed with a public fake key ([`registry.ts`](cli/test-registry/registry.ts)). The web app shows it under a permanent "TEST DATA" banner.
- **The Varial extension has not been tried.** Its connection is tested with a stand-in ([`wallet.test.ts`](web/src/wallet.test.ts)); the live app has been tried with the throwaway account.
- All money is testnet play money. The contract has not been audited.

## Limits

- **Bumptip does not notify authors.** Someone has to tell them.
- **A stolen npm account can claim.** Payers can leave during the delay, only for claims that arrive after their payment. If the thief uses the largest number, the claim is permanent: every later payment goes to them, even after the owner recovers the account. The app shows a standing claim before asking for money.
- **The testnet delay of 1 day is short.** A mainnet deployment should use 7 days or more.
- **npm controls the registry.** It [may remove content](https://docs.npmjs.com/policies/open-source-terms), and could refuse or stop signing such versions.
- **Whoever sets npm's key is trusted.** The contract's admin can announce a new key, which takes effect after a public delay, and could then sign false claims and, after the claim delay, collect what waits. The contract gives the admin no other way to move money, and none to change the code.
- **A token's issuer can freeze or claw back** what the contract holds in that token.
- **An address that cannot receive a token** (no USDC trustline, for example) blocks its release until fixed.
- **One payment covers 35 packages at most**, a network limit.
- **Two browser tabs can act at the same instant.** If both sign the same refund or release, both can send it: the contract refuses the second, which costs a network fee at most. Payments are guarded by a browser lock and a note of the payment under way, which need HTTPS and access to site data. Without HTTPS there is no lock: two tabs that pay at the same instant could send the same payment twice. If the browser blocks site data there is neither: a second tab, or the same one after a reload, does not know about a payment whose result is still awaited and could send it again.
- **Two small pieces of cryptography are written by hand**, because no library we use does them. [`signature.ts`](cli/src/core/signature.ts) turns npm's DER signatures into the form the contract takes, with the smaller of the two possible `s`. `check_key` in [`npm.rs`](soroban/src/npm.rs) writes a signature that is valid for any key except two, which it [refuses](docs/contract.md#example-data), to have the host check that a new npm key is on the curve. The browser, Node and the Stellar host do the verifications themselves. Both pieces are tested with [public vectors](contracts/wycheproof-p256.json), a small part of [Project Wycheproof](https://github.com/C2SP/wycheproof)'s; no cryptographer has reviewed them.
- **Past activity is short-lived**: Stellar servers keep events for a few days. Current balances and claims are read from the contract.
- **Two known advisories remain in the Rust test dependencies**, [RUSTSEC-2026-0387](https://rustsec.org/advisories/RUSTSEC-2026-0387) and [RUSTSEC-2026-0620](https://rustsec.org/advisories/RUSTSEC-2026-0620). They come with Soroban's test host, which does not take the patched versions; the affected crates are not in the deployed contract. CI audits npm and Rust dependencies, and ignores only these two, [with the reasons](soroban/.cargo/audit.toml).

[docs/contract.md](docs/contract.md#who-is-trusted) gives the details.

## Similar projects

| Project | What it already does | What Bumptip does differently |
|---|---|---|
| [dotkeys](https://github.com/a252937166/dotkeys#readme), same hackathon | Holds money on Stellar for a GitHub account that has not signed up but publishes a plain ed25519 SSH key; the recipient collects by signing with that key | Pays an npm package name; the proof is a version signed by npm, so no SSH key is involved |
| [Drips](https://docs.drips.network/get-support/claim-your-repository/) | Can fund a GitHub repository before its maintainers claim it; they claim with a `FUNDING.json` holding an Ethereum address | Pays an npm package name, without a repository file |
| [tea](https://docs.tea.xyz/tea/i-want-to.../begin-earning-tea-and-interact-with-the-protocol/registering-an-oss-project) | The maintainer registers the project and commits a `tea.yaml` | Money can wait before the author registers anywhere |
| [GitHub Sponsors](https://docs.github.com/en/sponsors/receiving-sponsorships-through-github-sponsors/setting-up-github-sponsors-for-your-personal-account) | The developer signs up, gives bank and tax information and is approved | Money can wait before the author does anything |

We found no other project that verifies an npm registry signature in a smart contract. That is the result of a search, not proof.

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

First, publish [a small package and its claim](docs/npm-spike.md) and see whether npm signs it. Then try the Varial extension, and lengthen the claim delay before any mainnet use. Tasks and their state: [docs/roadmap.md](docs/roadmap.md).

## Team

[enzoblain](https://github.com/enzoblain)

## License

[Apache License 2.0](LICENSE)
