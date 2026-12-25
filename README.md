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

_Where and how each sponsor technology is used, with links to the relevant files._

## Getting started

### Prerequisites

### Installation

```bash
TBD
```

### Run

```bash
TBD
```

## Project structure

## Roadmap

## Team

[enzoblain](https://github.com/enzoblain)

## License

[Apache License 2.0](LICENSE)
