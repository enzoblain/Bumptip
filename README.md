# Bumptip

> Pay any npm package, even if its author never signed up: they collect by publishing a version whose number is their Stellar address.

Built for **Stellar Hacks: Full Orbit**. Stellar testnet only.

> **Not tried yet:** publishing such a version on npm. We do not know whether npm accepts and signs it ([docs/npm-spike.md](docs/npm-spike.md)). Every claim on testnet so far uses test data signed with a fake key.

## Demo

**Live app: <https://enzoblain.github.io/Bumptip/>**. No wallet needed: choose *Use a sample*, then *Create a throwaway account*.

Or run the whole life of a payment on testnet, with three refused claims and a link to every transaction:

```bash
git clone https://github.com/enzoblain/Bumptip.git && cd Bumptip
npm ci && npm run demo
```

It needs Node 22.18 or later and a network connection: no key, account, Rust or wallet. The demo takes about 1 min 40 s, 1 minute of which is the public delay of the test contract. [docs/testnet.md](docs/testnet.md) details each step.

![Pay page of the web app](docs/images/pay.jpg)
![A complete claim, made with test data](docs/images/claim.jpg)

## Proof

"Real" means data published by npm. "Test data" means a fake registry, a **fake npm key that anyone can use**, and a separate contract. All transactions are on testnet.

| Claim | Data | Proof |
|---|---|---|
| A Soroban contract accepts npm's real P-256 signature, on `express@5.3.0` (on a separate contract without money) | Real | [transaction](https://stellar.expert/explorer/testnet/tx/759f6793a32e0499a086f95d07829ac04fb598cceaea861c53bb8ad838ceab3a), [`npm.rs`](soroban/src/npm.rs) |
| One transaction pays four packages from the live app | Real names, play money | [transaction](https://stellar.expert/explorer/testnet/tx/5ef969058bfcfd81df083af04749bad83fe8240905a12a721dbf292f5308fae5), [`fund`](soroban/src/lib.rs) |
| A claim records the author's address | Test data | [transaction](https://stellar.expert/explorer/testnet/tx/3a78538ceb60284ccc30e92342174b10e9d16f69b37e2369f676728318098337) |
| After the delay the money reaches an address that had no account before | Test data | [transaction](https://stellar.expert/explorer/testnet/tx/407801d10a9820da600386a4649ff9019be47f84c021118684291f4b3281fe31), [the check](scripts/demo/run.ts) |
| Refused: the address in the version was replaced | Test data | [failed transaction](https://stellar.expert/explorer/testnet/tx/16822f3de44d929da47f15d814afcae6e3d299e7855f5ed4ccf2462bf6cc8ede) |
| Refused: the signature is for another package | Test data | [failed transaction](https://stellar.expert/explorer/testnet/tx/1e3826a8a9f508f5b2e83bb7838e5e09193bb99c2460dc5ccdb638f4940637d3) |
| Refused: the same claim sent again | Test data | [failed transaction](https://stellar.expert/explorer/testnet/tx/8e0584ba2af03ed92e86bcca49d57488851ceb35fc40c6fcc7baba5c96a94c2e) |
| A payer takes unclaimed money back (after 5 minutes on the test contract) | Test data | [transaction](https://stellar.expert/explorer/testnet/tx/3f35b8ce6ce30d19734441058c806858bcc84069d1df2d6bee7e33d2c4ffcbbe), [`refund`](soroban/src/lib.rs) |
| The contract's rules are unit tested, with a real npm signature among the cases | Both | [`test.rs`](soroban/src/test.rs), run by [CI](.github/workflows/ci.yml) |
| The web app and the CLI check signatures with the same code | | [`signature.ts`](cli/src/core/signature.ts) |

A refused transaction shows as "Failed" in the explorer, without the reason: [docs/testnet.md](docs/testnet.md#how-refusals-are-proven) explains how the demo reads it.

## The problem

Paying an open-source author today usually starts with the author: GitHub Sponsors, for example, asks for [bank and tax information and an approval](https://docs.github.com/en/sponsors/receiving-sponsorships-through-github-sponsors/setting-up-github-sponsors-for-your-personal-account) first. Until someone does that, there is nowhere to send the money. In Tidelift's 2024 survey of more than 400 maintainers, [60% described themselves as unpaid hobbyists](https://dev.to/tidelift/60-of-maintainers-are-still-not-paid-for-their-work-35jo).

Bumptip is for:

- **teams and developers** who want to pay the packages in their `package.json` now, without waiting for each author;
- **authors of npm packages**, who collect with what they already have: the right to publish their package, and a Stellar address.

## The solution

1. Drop a `package.json` in the web app and choose an amount. It is split between the public npm packages and sent in one transaction. The others are listed with the reason.
2. The money waits in a Soroban contract, under each package's name.
3. The author publishes a small version, `0.0.0-stellar.<n>.<address>`, under a separate tag.
4. Anyone brings npm's signature on it to the contract. After a public delay, the money goes to that address. Unclaimed money goes back to its payer.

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

A claim stands until a larger `n` replaces it: the author publishes once, and later payments follow. [docs/contract.md](docs/contract.md) gives every function, error and rule.

There is no server. The [web app](web/src/main.tsx) is a static site that reads npm and Stellar from the browser. The [`bumptip` command](cli/src/main.ts) verifies, claims and releases ([docs/cli.md](docs/cli.md)).

## Built with Stellar

- **Soroban**: the [escrow contract](soroban/src/lib.rs) holds the money and verifies the npm registry's signature with the host function `secp256r1_verify` ([`npm.rs`](soroban/src/npm.rs)).
- **Stellar asset contracts**: payments go through the token interface. The app offers XLM and testnet USDC ([`deployments.json`](contracts/deployments.json)).
- **Stellar SDK**: [`escrow.ts`](cli/src/core/escrow.ts) prepares, sends and follows the calls, for both the CLI and the web app.
- **Varial**, the wallet formerly called Freighter: [`wallet.ts`](web/src/wallet.ts). The app can also create a throwaway testnet account.

## Contracts

Network: Stellar **testnet** (`Test SDF Network ; September 2015`). Recorded in [`contracts/deployments.json`](contracts/deployments.json).

| Contract | Trusted key | Claim delay / refund period |
|---|---|---|
| Escrow, the default: [`CDFDQKIWYDRFBX3B5D2YFRJHPG5MS2WIN6WHCKJIULIV2DOXQLV4MO6P`](https://stellar.expert/explorer/testnet/contract/CDFDQKIWYDRFBX3B5D2YFRJHPG5MS2WIN6WHCKJIULIV2DOXQLV4MO6P) ([deployment](https://stellar.expert/explorer/testnet/tx/ca328a745f14eb829c26c70335c708c78e833800b4822e6d48d41893dd6673f6)) | npm's real key | 1 day / 180 days |
| Escrow for test data: [`CABQ6BHEOGPIJZXLWDWC3AXHXBESAMHJB375REUT62PCIYWNZXEBT5KR`](https://stellar.expert/explorer/testnet/contract/CABQ6BHEOGPIJZXLWDWC3AXHXBESAMHJB375REUT62PCIYWNZXEBT5KR) ([deployment](https://stellar.expert/explorer/testnet/tx/0f761f5fbaafc60956f8916131c7f618c1c3de494c324131b4075c78e3ec15e9)) | a fake key | 1 minute / 5 minutes |
| Signature check, holds no money: [`CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ`](https://stellar.expert/explorer/testnet/contract/CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ) | | |

Both escrows run the code of this repository: `npm run build` (stellar CLI 28.1.0, Rust 1.97.1) gives the Wasm hash `f93170b5…1c49` recorded in [`deployments.json`](contracts/deployments.json), and `stellar contract fetch --network testnet --id <contract>` returns a file with that SHA-256 (checked on 2026-12-25). The contracts are [kept by testnet until 2027-06-23](docs/testnet.md#until-when-the-contracts-last), unless testnet is reset.

## What is simulated, and what has not been tried

- **npm has not been asked to publish a claim version.** `npm publish --dry-run` accepts the format, and nothing more is known. If the registry refuses it or does not sign it, the design does not work. [docs/npm-spike.md](docs/npm-spike.md) is the test that remains.
- **Claims use test data**: a fake registry signed with a public fake key ([`registry.ts`](cli/test-registry/registry.ts)). The web app shows it under a permanent "TEST DATA" banner.
- **The Varial extension has not been tried.** Its connection is tested with a stand-in ([`wallet.test.ts`](web/src/wallet.test.ts)); the live app has been tried with the throwaway account.
- All money is testnet play money. The contract has not been audited.

## Limits

- **Nobody tells the author.** Someone has to.
- **A stolen npm account can claim.** Payers can leave during the delay, only for claims that arrive after their payment. If the thief uses the largest number, the claim is permanent: every later payment goes to them, even after the owner recovers the account. The app shows a standing claim before asking for money.
- **The testnet delay of 1 day is short.** A mainnet deployment should use 7 days or more.
- **npm controls the registry.** It [may remove content](https://docs.npmjs.com/policies/open-source-terms), and could refuse or stop signing such versions.
- **Whoever sets npm's key is trusted.** The contract's admin can announce a new key, which takes effect after a public delay, and could then sign false claims. The admin cannot touch the money or change the code.
- **A token's issuer can freeze or claw back** what the contract holds in that token.
- **An address that cannot receive a token** (no USDC trustline, for example) blocks its release until fixed.
- **One payment covers 35 packages at most**, a network limit.
- **Past activity is short-lived**: Stellar servers keep events for a few days. Current balances and claims are read from the contract.

[docs/contract.md](docs/contract.md#who-is-trusted) gives the details.

## Similar projects

| Project | How a recipient gets paid | Difference |
|---|---|---|
| [dotkeys](https://github.com/a252937166/dotkeys#readme), same hackathon | Pays a GitHub username; the recipient signs with their SSH key | Bumptip pays an npm package name; the proof is a published version signed by npm |
| [Drips](https://docs.drips.network/get-support/claim-your-repository/) | The maintainer commits a `FUNDING.json` with an Ethereum address to the GitHub repository | No repository file: the proof comes from npm |
| [tea](https://docs.tea.xyz/tea/i-want-to.../begin-earning-tea-and-interact-with-the-protocol/registering-an-oss-project) | The maintainer registers the project and commits a `tea.yaml` | No registration |
| [GitHub Sponsors](https://docs.github.com/en/sponsors/receiving-sponsorships-through-github-sponsors/setting-up-github-sponsors-for-your-personal-account) | The developer signs up, gives bank and tax information and is approved | Money can be set aside before the author does anything |

We found no other project that verifies an npm registry signature in a smart contract. That is the result of a search, not proof.

## Getting started

Prerequisites: Node.js 22.18 or later. To build or test the contract: Rust (stable) with the `wasm32v1-none` target, and the [stellar CLI](https://developers.stellar.org/docs/tools/cli) 28.1.

```bash
npm ci
npm run dev                            # web app on http://localhost:5173
npm run demo                           # the whole life of a payment on testnet
npx --no bumptip verify express@5.3.0  # check the npm signature of any version
npm run build                          # build the contract
npm test                               # CLI, scripts, web app and contract tests
```

`npm run build:web` writes the static site to `web/dist`. Each push to `main` publishes it on GitHub Pages ([`pages.yml`](.github/workflows/pages.yml)). [docs/cli.md](docs/cli.md) shows how to claim a package's money and how to rehearse a claim with test data.

## Project structure

```
soroban/     Soroban escrow contract
cli/         The `bumptip` command, and a fake npm registry for test data
web/         Web app: pay a package.json, follow a claim, take money back
contracts/   Testnet deployments, shared example data, and a recorded claim
scripts/     Testnet demo, contract lifetimes, and the npm test package
docs/        Contract reference, CLI, testnet guide, npm spike, submission text
```

## Roadmap

First, publish the [test package](docs/npm-spike.md) and see whether npm signs it. Then try the Varial extension, and lengthen the claim delay before any mainnet use. Tasks and their state: [docs/roadmap.md](docs/roadmap.md).

## Team

[enzoblain](https://github.com/enzoblain)

## License

[Apache License 2.0](LICENSE)
