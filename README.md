# Bumptip

> Pay any npm package, even if its author never signed up: they collect by publishing a version whose number is their Stellar address.

**Not tried yet:** publishing such a version on npm. Whether npm accepts and signs it is [the main open question](docs/npm-spike.md); claims have only run with test data.

Built for **Stellar Hacks: Full Orbit**.

## Demo

- Live app: _coming soon_
- Demo video: _coming soon_

## The problem

Paying an open-source author today requires them to sign up on a platform first. Many never do, so the money never reaches them.

## The solution

Drop a `package.json` in the web app, split an amount across its dependencies, and the money waits in a Soroban contract. The author publishes a small `0.0.0-stellar.<n>.<address>` version; the contract verifies the npm registry signature over it and releases the money after a public delay.

## How it works

1. `fund` puts money aside in the escrow contract, under the package's name.
2. The author publishes `0.0.0-stellar.<n>.<address>` on npm. The design counts on npm to accept this version and sign it like the others, but **this publication has not been tried yet**: see [docs/npm-spike.md](docs/npm-spike.md).
3. Anyone brings npm's signature on that version to `claim`. The contract checks it with npm's key and starts a public delay, during which payers can take their money back.
4. After the delay, `release` sends the money to the address in the version. After the refund period, a payer can take back money nobody collected, by calling `refund`.

[docs/contract.md](docs/contract.md) describes the contract and who has to be trusted. [docs/cli.md](docs/cli.md) describes the command line tool. The [web app](web/src/main.tsx) is a static site: it reads npm and Stellar from the browser, and has no server.

## Built with Stellar

- **Soroban**: [`soroban/`](soroban/src/lib.rs) holds the money, and verifies the npm registry's P-256 signature with the host function `secp256r1_verify` ([`npm.rs`](soroban/src/npm.rs)). It works with any Stellar asset through the token interface.
- **Stellar SDK**: [`escrow.ts`](cli/src/core/escrow.ts) prepares, sends and follows the contract calls. The addresses are in [`deployments.json`](contracts/deployments.json). The CLI and the web app share this code.
- **Varial**, the wallet formerly called Freighter: [`wallet.ts`](web/src/wallet.ts) connects it to the web app, on testnet only. The same file can create a throwaway testnet account, funded by friendbot, to try the app without an extension.

## Getting started

### Prerequisites

- Node.js 22.18 or later
- To build the contract: Rust (stable), with the `wasm32v1-none` target
- [stellar CLI](https://developers.stellar.org/docs/tools/cli) 28.1

### Installation

```bash
npm ci
```

### Run

Open the web app on http://localhost:5173. Without a wallet, choose **Create a throwaway account**:

```bash
npm run dev
```

`npm run build:web` writes the static site to `web/dist`. It works from any folder of a web server. Each push to `main` publishes it on GitHub Pages ([`pages.yml`](.github/workflows/pages.yml)).

Check the npm signature of any package. This needs neither Rust nor a Stellar account:

```bash
npx --no bumptip verify express@5.3.0
```

Run the whole life of a payment on testnet, with three refused claims and a link to every transaction. This takes about 1 min 40 s and needs neither a key nor an account:

```bash
npm run demo
```

The demo checks a real npm signature, then uses test data signed with a fake key for the claims: [docs/testnet.md](docs/testnet.md) says which part is which.

[docs/cli.md](docs/cli.md) shows how to claim a package's money, and how to rehearse a whole claim on testnet with test data. No claim signed by npm has run yet: [docs/npm-spike.md](docs/npm-spike.md) explains what remains to be tested.

### Build and test

```bash
npm run build
npm test
```

## Project structure

```
soroban/            Soroban escrow contract
cli/                The `bumptip` command, and a fake npm registry for test data
contracts/          Testnet deployments, example data shared by the components, and a recorded claim
scripts/            Testnet demo, contract lifetimes, and the npm test package
web/                Web app: pay a package.json, follow a claim, take money back
docs/               Contract reference, testnet guide, roadmap, npm spike and contributor rules
```

## Roadmap

[docs/roadmap.md](docs/roadmap.md) lists the tasks and their state.

## Team

[enzoblain](https://github.com/enzoblain)

## License

[Apache License 2.0](LICENSE)
