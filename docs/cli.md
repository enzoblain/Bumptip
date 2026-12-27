# Command line tool

`bumptip` checks npm versions, and takes a claim from its preparation to the payment. It runs on Stellar **testnet** only, and never publishes anything on npm. Its code is in [`cli/`](../cli/src/main.ts).

Run it from a clone, after `npm ci`. The `--no` option makes npx use this copy only, and never look for a package named `bumptip` on npm.

| Command | What it does | Signs a transaction |
|---|---|---|
| `npx --no bumptip verify <package[@version]>` | Checks the npm signature, the file and the claim of a version. Says whether the contract accepts the claim's number and npm's key now. Without a version: the largest claim it accepts, else the one that stands, or `latest` if there is no claim | no |
| `npx --no bumptip claim <package> --to <G...>` | Prepares the claim version in a temporary folder and shows the command that publishes it. Always a new number, even if a published claim already pays this address | no |
| `npx --no bumptip claim <package[@version]>` | Checks the published claim, submits it and shows the delay. If the contract already has it, only shows its state. Without a version, refuses to choose between claims that pay different addresses, and lists them | yes |
| `npx --no bumptip release <package>` | Sends the waiting money to the author once the delay is over, or shows the time left. Looks for XLM and USDC only | yes |

`npx --no -- bumptip --help` shows the help. Without this `--`, npx shows its own.

Put `--` before a package name that starts with a dash: `npx --no bumptip verify -- --hiljson`.

It exits with 0 when the command did what was asked, 1 when a check failed or the delay is not over, 2 when an argument is missing or malformed. A version that is authentic exits with 0, even if it is not a claim or if the contract refuses its number for now.

## The account that signs

Any funded testnet account can submit a claim or release money: it only pays the fee, and the money always goes to the address in the version. Give it through the environment, never as an argument:

- `STELLAR_IDENTITY`: the name of a stellar CLI identity. The key stays with the stellar CLI.
- `STELLAR_SECRET_KEY`: a testnet secret key.

[`.env.example`](../.env.example) lists every variable.

## Claim the money of your package

1. `npx --no bumptip claim <package> --to <your address>` picks the number, and writes a package that holds only a `package.json` and a README.
2. Check that folder, then run the command it shows: `npm publish <folder> --tag stellar`. Your own files and your `latest` tag do not change.
3. Run the second command it shows, `npx --no bumptip claim <package>@<version>`, to submit it.
4. After the delay, anyone runs `npx --no bumptip release <package>`.

The contract accepts a number at most [100 above the standing claim](contract.md#claim-numbers), and at most 100 for a first claim. Step 1 ignores published numbers beyond that. Within it, it prefers a number that nobody used and that no other version can replace at once, removed versions included. Then comes such a number that another address used too: npm takes it, because the address is part of the version, but the other version could be submitted first. If no number is safe, it takes the largest and says which version threatens it.

`npx --no bumptip claim <package>` also works while every claim that counts pays the same address. As soon as two addresses compete, those of the standing claim and of older ones included, it sends nothing and lists them with the command for each: the largest number can be a thief's. A version out of reach is refused before anything is sent. If someone else claimed your package, see [take a claim back](contract.md#take-a-claim-back).

npm accepted and signed such a version on 2026-12-27, for a package of our own: the only one tried so far. See [npm-spike.md](npm-spike.md), with each command and its result.

While npm checks a new package, it lists a temporary version, `0.0.0-stage`, which stays in the list: it is not a claim. npm can also list several signatures for a version. The command takes one that verifies, made with the contract's key if there is one.

## Rehearse with test data

`--test-data` replaces npm by a fake registry, a local file signed with a fake key, and uses a separate contract that trusts this key. Each command prints a `TEST DATA` line first and last, and the folders it prepares are marked as test data and private, so that npm refuses to publish them. Without the option, neither is ever used.

Anyone can sign with the fake key: it is derived from a public label in [`cli/test-registry/registry.ts`](../cli/test-registry/registry.ts). Anyone can therefore take the money held by the test contract. Its delays are short: 1 minute for a claim, 5 minutes for a refund.

```bash
export STELLAR_IDENTITY=<a funded testnet identity>

# A fake registry with one package, bumptip-example
npm run test-registry

# Someone pays 4 XLM
stellar contract invoke --network testnet --source "$STELLAR_IDENTITY" --send=yes \
  --id CBJ6A2ISH35GWS2263T5SGBEBFH6G5BDIWUWVCC3P7Q56TRUMMHLU5NF \
  -- fund --payer "$STELLAR_IDENTITY" --token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC \
  --payments '[{"package":"bumptip-example","amount":"40000000"}]'

# The author claims
npx --no bumptip claim bumptip-example --to <address> --test-data
npm run test-registry -- <folder shown by the previous command>
npx --no bumptip claim bumptip-example@<version shown by the first command> --test-data

# A minute later
npx --no bumptip release bumptip-example --test-data
```

## Contracts on testnet

[`contracts/deployments.json`](../contracts/deployments.json) records the network, the contracts, their code hash, keys and durations, and the tokens. The CLI, the web app and the demo all read it.

| Contract | Key | Claim delay | Refund period |
|---|---|---|---|
| [`npm`](https://stellar.expert/explorer/testnet/contract/CCFZOC3TLD2PU53T37JWJZ3NUCL6OG435QXPJ67LSCZDQYSCPKAIOCST), the default | npm's real key | 1 day | 180 days |
| [`test`](https://stellar.expert/explorer/testnet/contract/CBJ6A2ISH35GWS2263T5SGBEBFH6G5BDIWUWVCC3P7Q56TRUMMHLU5NF), with `--test-data` | fake key | 1 minute | 5 minutes |

A third contract, `signatureCheck`, holds no money: [the demo](testnet.md) uses it to check a real npm signature. [testnet.md](testnet.md#until-when-the-contracts-last) says until when testnet keeps them.

The 1-day claim delay is a testnet value, chosen so that a real claim can be followed to its payment during the hackathon. It gives payers and the package's owner little time to react to a stolen npm account: a mainnet deployment should use a longer one, [7 days or more](contract.md#durations).

## Modules shared with the web app

[`cli/src/core/`](../cli/src/core) uses only web APIs and the Stellar SDK, and bundles for a browser. The web app imports it as `bumptip/core/<module>.ts`, from the `exports` of [`cli/package.json`](../cli/package.json):

| Module | Role |
|---|---|
| `claim-version.ts` | writes and reads claim versions. Imports nothing: it is also the code of the [npm package](npm-spike.md#the-package) to publish |
| `claim-rule.ts` | tells which numbers the contract accepts, for the CLI and the web app |
| `registry.ts`, `signature.ts` | read npm; check signatures and convert them for the contract |
| `escrow.ts` | calls the contract, with any signer |
| `contract-values.ts`, `escrow-errors.ts` | write what the contract takes and read what it returns; explain its refusals |
| `connection.ts` | asks a Stellar server, once it proved to be on testnet |
| `transactions.ts` | builds, sends and follows a transaction: the only place that reads a server's answer to a sent transaction |
| `history.ts` | reads past events |
| `friendbot.ts` | creates a testnet account, for the web app and the demo |
| `signer.ts` | what signs, and a signer for a key held in memory |
| `deployments.ts`, `format.ts` | give the addresses and links; write amounts, durations and commands |

Each command has its file in [`cli/src/commands/`](../cli/src/commands).

In a browser, `fetchRegistryKeys` fails on npm: its key list has no CORS header, unlike its packages and files (checked on 2026-12-25). Compare with the contract's `npm_key()` or `registryPublicKey` in `contracts/deployments.json` instead. The "not found" answer for a scoped package has no CORS header either, so a browser cannot tell it from a lost connection: `fetchLatest` asks for `/<name>/latest`, which has one.

A whole package document can weigh over 25 MB, so the web app reads one version: `fetchTaggedClaim` returns the claim that the `stellar` tag points to. It does not see a claim published under another tag, but shows it like any other once it is submitted.

After a transaction is sent, a lost connection does not mean that it failed. `transactions.ts` then throws an `UnconfirmedError` with the hash, and `Escrow.findOutcome` tells later whether it passed, or that nobody can tell because the server no longer keeps that period. Transactions are dated with the network's time, so this does not depend on the computer's clock. A signer's `beforeSend` gives the hash before anything is sent: the web app records it there, so that a reload or another tab follows the payment, refund or release instead of offering it again.
