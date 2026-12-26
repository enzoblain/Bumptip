# npm spike: does the registry sign a version that is a Stellar address?

**Decision: PENDING.** The test package is ready but has not been published yet.

Bumptip only works if the public npm registry accepts a version such as `0.0.0-stellar.1.<address>` and signs it like any other. If it does not, the project stops.

## What is already known

| Question | Result | Evidence |
|---|---|---|
| Does the npm client accept the version format? | Yes | `npm run spike:build` ends with `npm publish --dry-run` |
| Can the registry signature of a real package be checked off chain? | Yes | `npx --no bumptip verify express@5.3.0` |
| Does a Soroban contract accept that signature on testnet? | Yes | [transaction](https://stellar.expert/explorer/testnet/tx/2e2c1d1919504f6a5f71f24ab62abd619baed02185b1dbf1683b7346bda3c671), contract `CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ` |
| Does it refuse the same signature over altered text? | Yes | Simulation fails with `Error(Crypto, InvalidInput)`; unit tests in [`signatures.rs`](../soroban/src/test/signatures.rs) |
| Does the npm registry accept the version format? | **Pending** | Needs the publication below |
| Does it sign that version? | **Pending** | Needs the publication below |

## The test package

`bumptip-registry-test` holds a `package.json` and a README that says it is a test. It has no code, no dependency and no install script. Its version contains a throwaway testnet address, set in [`scripts/npm-spike/test-package.ts`](../scripts/npm-spike/test-package.ts); the secret key is not in the repository.

## Run the test

1. Build the package. This never publishes anything:

   ```bash
   npm ci && npm run spike:build
   ```

2. Log in with `npm login`, then publish from the repository root:

   ```bash
   npm publish ./scripts/npm-spike/dist/bumptip-registry-test-0.0.0-stellar.1.GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR.tgz --tag stellar --access public
   ```

   npm shows the publishing account's username and email address on the public registry.

3. Check what the registry signed. This looks at the npm signature, the file and the address in the version, and exits with 0 when everything passes:

   ```bash
   npx --no bumptip verify bumptip-registry-test
   ```

4. Submit it to the contract that holds npm's real key, with any funded testnet identity:

   ```bash
   STELLAR_IDENTITY=<identity> npx --no bumptip claim bumptip-registry-test
   ```

   This contract has a testnet delay of 1 day: `npx --no bumptip release bumptip-registry-test` only works after it.

## Decision rule

- **Go**: steps 2, 3 and 4 succeed.
- **No-go**: the registry refuses the version, or publishes it without a valid signature over `name@version:integrity`.

## To observe at publication

This package has no earlier version, so the registry may also point `latest` at the claim: step 3 says so if it does. That says nothing about a package that already has a `latest` version, which `--tag stellar` should leave alone; this spike does not test that case.
