# Bumptip

> Pay any npm package, even if its author never signed up: they collect by publishing a version whose number is their Stellar address.

Built for **Stellar Hacks: Full Orbit**.

## Demo

- Live app: _coming soon_
- Demo video: _coming soon_

## The problem

Paying an open-source author today requires them to sign up on a platform first. Many never do, so the money never reaches them.

## The solution

Drop a `package.json`, split an amount across its dependencies, and the money waits in a Soroban contract. The author publishes a small `0.0.0-stellar.<n>.<address>` version; the contract verifies the npm registry signature over it and releases the money after a public delay.

## How it works

_Architecture overview and diagram to be added as the project is built._

## Built with Stellar

- **Soroban**: [`soroban/`](soroban/src/lib.rs) verifies the npm registry's P-256 signature with the host function `secp256r1_verify`.

## Getting started

### Prerequisites

- Node.js 22.18 or later
- Rust (stable), with the `wasm32v1-none` target
- [stellar CLI](https://developers.stellar.org/docs/tools/cli) 28.1

### Installation

```bash
npm ci
```

### Run

There is no app to run yet. What works today is the check of an npm registry signature:

```bash
npm run spike:check -- express@5.3.0
```

[docs/npm-spike.md](docs/npm-spike.md) explains the test on the real registry and its result.

### Build and test

```bash
npm run build
npm test
```

## Project structure

```
soroban/            Soroban contract; for now, the npm signature check
contracts/          Example data that the contract and the scripts are both tested on
scripts/npm-spike/  npm test package, and registry signature check
web/                Hosting settings of the future web app
docs/               Roadmap, npm spike and contributor rules
```

## Roadmap

## Team

[enzoblain](https://github.com/enzoblain)

## License

[Apache License 2.0](LICENSE)
