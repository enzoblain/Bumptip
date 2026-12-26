# bumptip-claim-version

Writes and reads npm version numbers that hold a Stellar address, such as:

```
0.0.0-stellar.1.GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR
```

[Bumptip](https://github.com/enzoblain/Bumptip) sets money aside for npm packages on Stellar. The author of a package says where to send it by publishing a version with such a number, called a claim. This package is for tools that want to prepare claims, or find them among the versions of a package. It has no dependency and no install script, and comes with TypeScript types.

## Use

```
npm install bumptip-claim-version
```

```js
import { formatClaimVersion, parseClaimVersion } from "bumptip-claim-version";

const address = "GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR";

const version = formatClaimVersion({ sequence: 1, address });
// "0.0.0-stellar.1.GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR"

parseClaimVersion(version); // { sequence: 1, address: "GDDY…" }
parseClaimVersion("1.0.0"); // null
```

To find the latest claim among version numbers:

```js
const [latest] = versions
  .map(parseClaimVersion)
  .filter((claim) => claim !== null)
  .sort((a, b) => b.sequence - a.sequence);
```

| Export | What it does |
|---|---|
| `formatClaimVersion({ sequence, address })` | Writes a claim version. Throws if the number is not an integer from 0 to 2^53 - 1, or if the address is not valid |
| `parseClaimVersion(version)` | Returns `{ sequence, address }`, or `null` for any other version |
| `looksLikeClaim(version)` | Tells whether a version was probably meant as a claim, even with a mistake in it |
| `isAccountAddress(address)` | Tells whether a text is the address of a Stellar account (`G…`), checksum included |
| `CLAIM_TAG` | `"stellar"`, the npm tag of claims: publishing under it is meant to leave `latest` alone |

It is an ES module.

## What it does not tell

- **Who published a version.** Check npm's signature on it first: the `bumptip verify` command of the [repository](https://github.com/enzoblain/Bumptip/blob/main/docs/cli.md) does.
- **Whether the account exists**, or whether someone holds its key.

Bumptip runs on the Stellar **test** network only: do not send real money to an address found this way.

## Source

Compiled from [`claim-version.ts`](https://github.com/enzoblain/Bumptip/blob/main/cli/src/core/claim-version.ts), which the Bumptip command and web app use too. License: Apache-2.0.
