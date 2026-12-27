# Escrow contract

Reference for the callers of [`soroban/`](../soroban/src/escrow.rs): the CLI and the web app. The contract keeps money under the name of an npm package until someone who can publish that package, normally its author, claims it.

## Life of a payment

```mermaid
stateDiagram-v2
    [*] --> Waiting: fund
    Waiting --> Delay: claim
    Delay --> Delay: claim with a larger n
    Delay --> Payer: refund
    Delay --> Payable: claim delay over
    Payable --> Author: release
    Payable --> Delay: claim with a larger n
    Payable --> Payer: refund, after the refund period
    Waiting --> Payer: refund, after the refund period
```

- **A claim stands** until a larger `n`, by at most 100, replaces it, even after a release. One publication is enough: the author does not publish again for later payments. See [claim numbers](#claim-numbers).
- **Money funded during or after a claim follows that claim.** If the delay is over, it can be released at once. Payers are protected by the delay only for claims that come after their payment, so an interface must show the standing claim before asking for money.
- **A release takes everything** that waits for one package in one token, from all payers. Each token is released on its own.
- **A refund takes everything** one payer has waiting for one package in one token.
- **A payout address that cannot receive the token** (no trustline, for example) makes `release` fail and changes nothing. The author can fix the account, or publish a larger `n` with another address. Otherwise payers can take the money back one refund period after the end of the delay, or after their latest payment if it is later.
- **An XLM release under 1 XLM fails if the payout address has no account** (token error 14), and changes nothing. The minimum is the network's, not the contract's: a transfer opens an account only if it brings two base reserves, 1 XLM in all. The author can create the account; otherwise the release passes once 1 XLM waits for the package.

A refund is possible when one of these is true, with `release_at = 0` if there is no claim:

- `now < release_at`: a claim's delay is running;
- `now >= max(funded_at, release_at) + refund_period`.

`funded_at` is the payer's latest payment for that package and token: paying again restarts the payer's own period, never another payer's.

## Functions

Amounts are in the token's smallest unit, times are ledger times in seconds, keys and signatures are bytes. "Authorization" is the address that must sign.

| Function | Authorization | Returns | Errors |
|---|---|---|---|
| `fund(payer: Address, token: Address, payments: Vec<Payment>)` | `payer` | nothing | 8803, 8806, 8807, token |
| `claim(package: String, version: String, integrity: String, signature: BytesN<64>)` | none | `Claim` | 8803, 8804, 8805, 8808, 8814, host |
| `release(package: String, token: Address)` | none | `i128`, amount sent | 8803, 8809, 8810, 8811, token |
| `refund(payer: Address, package: String, token: Address)` | `payer` | `i128`, amount sent | 8803, 8812, 8813, token |
| `announce_key(key: BytesN<65>)` | admin | `u64`, effective time | 8802 |
| `get_claim(package: String)` | none | `Option<Claim>` | 8803 |
| `balance(package: String, token: Address)` | none | `i128`, from all payers | 8803 |
| `get_deposit(payer: Address, package: String, token: Address)` | none | `Option<Deposit>` | 8803 |
| `npm_key()` | none | `BytesN<65>` | |
| `next_npm_key()` | none | `Option<NextKey>` | |
| `config()` | none | `Config` | |

| Type | Fields |
|---|---|
| `Payment` | `package: String`, `amount: i128` |
| `Claim` | `sequence: u64`, `payout: Address`, `release_at: u64` |
| `Deposit` | `amount: i128`, `funded_at: u64` |
| `NextKey` | `key: BytesN<65>`, `effective_at: u64` |
| `Config` | `admin: Address`, `claim_delay: u64`, `refund_period: u64`, `rotation_delay: u64` |

### Paying several packages

`fund` makes one transfer for the whole list, and keeps nothing if any line is refused. A package may appear twice.

Send **at most 35 packages per transaction** and split longer lists. The network limits the events of a transaction to 16 KB: on testnet, 60 packages with 28-character names passed and 90 did not; with names of the maximum length, 35 passed and 40 did not. The simulation does not catch this limit: the transaction fails once submitted, and its fee is lost.

### What a claim must contain

The contract rebuilds the text npm signs, `<package>@<version>:<integrity>`, and checks it with its own npm key. It refuses anything that would leave a doubt about where a part ends.

| Argument | Accepted |
|---|---|
| `package` | `name` or `@scope/name`, 214 characters at most. Each part has letters, digits and `-_.!~*'()`. An unscoped name does not start with `.` or `_`, the part after a scope does not start with `.` |
| `version` | `0.0.0-stellar.<n>.<address>`: `n` from 0 to 2^53 - 1 without leading zeros, then a `G...` address. This is the format; [claim numbers](#claim-numbers) gives the numbers accepted at a given time |
| `integrity` | `sha512-` and 88 base64 characters |
| `signature` | `r` then `s`, 32 bytes each, with `s` in the lower half. npm publishes DER and does not guarantee a low `s`: convert it first |

The name rules are those of npm's [`validate-npm-package-name`](https://github.com/npm/validate-npm-package-name) for existing packages, old names included. They accept all 4,848,980 names of the [`all-the-package-names`](https://www.npmjs.com/package/all-the-package-names) list, version 2.0.2665. They are looser in two cases, where the money can only be refunded: a leading `-`, because the package [`-`](https://www.npmjs.com/package/-) exists, and the reserved names `node_modules` and `favicon.ico`.

### Claim numbers

| Before the claim | Numbers accepted | Otherwise |
|---|---|---|
| No claim | 0 to 100 | 8814 |
| Claim `n` stands | `n + 1` to `n + 100` | 8808 up to `n`, 8814 above `n + 100` |

The limit protects from someone who could publish the package for a while, with a stolen npm token for example. Without it, they would publish the largest number once, and nobody could ever replace their claim. With it:

> Once only the owner can publish the package, each return of a thief uses up a version published while they had access, so the owner takes the claim back for good after at most a + 1 new publications, a being the number of thief versions numbered above the standing claim.

What is **not** guaranteed:

- **A constant cost.** A thief who published many versions can return as many times.
- **Knowing when it is over.** Versions may be hidden: npm no longer serves a removed version, but whoever kept its signature can still submit it.
- **Money already released, or paid while a thief's claim has its delay over.** It can leave at once.
- **Anything while the thief can still publish.** Take back the npm account and its tokens first.
- **An answer without anyone to give it.** Someone has to answer each return within the claim delay.

Anyone can submit any signed version, so each version within reach is a step to the next ones, the owner's spare versions included. Never publish spare versions above the number you aim at.

Future work: an unpredictable next number, chosen by the contract at each claim, would make every hoarded version useless at once.

## Take a claim back

For an owner whose package was claimed by someone else. The commands are those of the [command line tool](cli.md).

1. Close the thief's access: change the npm password, revoke the tokens, check the maintainers. Nothing below holds before that.
2. `npx --no bumptip claim <package> --to <your address>` picks a number above the standing claim, and above every version on npm within reach when it can. Publish what it prepares.
3. Submit it with the command it printed, which names the exact version. The delay starts again, and payers can take their money back meanwhile.
4. Watch the package until the delay is over. If the thief submits another version, do steps 2 and 3 again before the end of the new delay.

To leave the thief fewer returns, climb past every version you can see instead of answering one by one: submit a version as high as the contract accepts, then the next, until yours is above them all. Versions already on npm, even the thief's, can serve as steps; until yours replaces it, such a step pays its own address, so do not leave it standing.

## Errors

| Code | Name | Meaning |
|---|---|---|
| 8801 | `InvalidConfig` | A duration given at deployment is out of bounds |
| 8802 | `InvalidKey` | The npm key does not start with `04`. A key that is not a point of the curve stops the call in the host instead: `Error(Crypto, InvalidInput)` from `announce_key`, `Error(Context, InvalidAction)` at deployment |
| 8803 | `InvalidPackage` | Not a package name |
| 8804 | `InvalidVersion` | Not a claim version |
| 8805 | `InvalidIntegrity` | Not a SHA-512 integrity |
| 8806 | `NoPayment` | The list of payments is empty |
| 8807 | `InvalidAmount` | An amount is zero or negative |
| 8808 | `StaleClaim` | A claim with this `n` or a larger one exists: replayed or older |
| 8809 | `NoClaim` | Nobody claimed the package |
| 8810 | `ClaimPending` | The delay is not over |
| 8811 | `NothingToRelease` | Nothing waits for this package in this token |
| 8812 | `NothingToRefund` | This payer has nothing there: never paid, refunded or released |
| 8813 | `RefundLocked` | Not refundable at this time |
| 8814 | `ClaimOutOfReach` | `n` is more than 100 above the standing claim, or above 100 for a first claim |

Two failures do not come from this list:

- `Error(Crypto, InvalidInput)`, from `claim`: the signature is not npm's for these values, or its `s` is high. An address with a wrong checksum also stops the call in the host, with another error.
- `Error(Contract, #n)` with another `n`: the token's own error. For Stellar assets, 10 is an insufficient balance, 13 a missing trustline, and 14 an amount too small to open the receiving account. The range 8801 to 8814 is used neither by Stellar assets (under 100) nor by the [OpenZeppelin contracts](https://github.com/OpenZeppelin/stellar-contracts) (up to 7007 on 2026-12-25). Another token could still use it: before trusting a code from `fund`, `release` or `refund`, know the token.

## Events

The first topic is the event name. The data is a map of the other fields.

| First topic | Other topics | Data |
|---|---|---|
| `funded` | `package`, `payer` | `token`, `amount` |
| `claimed` | `package` | `sequence`, `payout`, `release_at` |
| `released` | `package` | `token`, `payout`, `amount` |
| `refunded` | `package`, `payer` | `token`, `amount` |
| `key_announced` | | `key`, `effective_at` |

`fund` emits one `funded` per line. No event marks the moment a claim becomes payable or an announced key takes effect: compare `release_at` and `effective_at` with the ledger time. RPC servers keep events for a few days only, so read the current state with the functions above.

## Durations

Set at deployment, in seconds, and never changed afterwards. A testnet demo can shorten them, and must say so: the testnet contract with npm's real key uses a claim delay of 1 day. A mainnet deployment should keep the intended value or a longer one.

| Parameter | Bounds | Intended value |
|---|---|---|
| `claim_delay` | 1 minute to 30 days | 7 days, `604800` |
| `refund_period` | `claim_delay` to 366 days | 180 days, `15552000` |
| `rotation_delay` | 1 minute to 90 days | 14 days, `1209600` |

```bash
stellar contract deploy --network testnet --source <identity> \
  --wasm soroban/target/wasm32v1-none/release/bumptip_escrow.wasm \
  -- --admin <address> --npm_key <hex> \
  --claim_delay 604800 --refund_period 15552000 --rotation_delay 1209600
```

The contracts in use are recorded in [`contracts/deployments.json`](../contracts/deployments.json).

npm's current key is in [`contracts/npm-signature.json`](../contracts/npm-signature.json), in the form the contract takes (`contract.publicKey`), and at <https://registry.npmjs.org/-/npm/v1/keys>.

## Storage lifetimes

| Entry | Key | Kind |
|---|---|---|
| Configuration, npm keys | | instance |
| Standing claim | package hash | persistent |
| Money waiting | package hash, token | persistent |
| Deposit | package hash, token, payer | persistent |

Each call that writes an entry extends it to the longest lifetime the network allows, about 180 days, unless it already has that to within a day. Funding or releasing a package also extends its claim; a refund does not. Every call that succeeds, except the read-only ones, extends the contract itself: its instance and its code.

The balance of the escrow in a token belongs to the token contract, which keeps Stellar assets' balances for about 30 days after they change. `npm run lifetimes -- --extend` extends it with the rest: see [testnet.md](testnet.md#until-when-the-contracts-last).

An entry nobody touched for longer is archived, not deleted. The money and the last `n` are still there: the next transaction that needs the entry restores it, for a fee, when it is prepared by simulation. An archived entry is never read as missing, so an old claim cannot be replayed that way.

## Who is trusted

- **The admin** chooses npm's key at deployment and is the only one who can announce another. A dishonest admin could announce their own key and sign false claims. The announcement is public and waits for the rotation delay, then each false claim waits for the claim delay, during which payers can leave. While the false key is in use, the owner's own versions are refused, so nobody can replace such a claim. The admin cannot touch the money, change the durations, replace the code or name another admin.
- **npm** is trusted to sign only what the owners of a package publish. It accepted and signed a claim version of [a package of our own](npm-spike.md), and could refuse others later: money paid to a package without a claim could then only go back to its payers. The signature does not say who published, so the contract cannot tell the author from someone else:
  - Any maintainer of the package, and anyone who holds a stolen account or token that can publish it, can claim. The money is not split: `release` sends everything to the standing claim's address. Another maintainer can only replace that claim with a [larger `n`](#claim-numbers) before the release.
  - A name can change hands. The [unpublish policy](https://docs.npmjs.com/policies/unpublish) lets owners remove a package that no other one depends on, within 72 hours, or later if it has a single owner and under 300 downloads a week. New versions can be published 24 hours after the last one is removed; the policy does not say that only the former owner can. Whoever gets the name could claim what waits under it.
- **A hijacked claim lasts until the owner replaces it.** Since a claim stands, every later payment to that package goes to the hijacker, without delay once theirs is over, even after the owner recovers the npm account. The owner can [take it back](#take-a-claim-back), one publication for each return of the hijacker, and nobody else can reset it. Interfaces must show the address and the date of the standing claim, and warn payers, before any payment.
- **The token and its issuer.** The issuer of a Stellar asset can freeze the escrow's balance, or take it back when the asset allows clawback. Releases and refunds then fail; after a partial clawback, the first ones pass and the last ones fail, because the recorded amounts exceed what is held. A token contract that misreports transfers has the same effect. Only the money held in that token is affected.

After a rotation, versions signed with the old key are refused; the author publishes a larger `n`. Standing claims are not affected.

## Example data

[`contracts/claims.json`](../contracts/claims.json) holds claims, package names and malformed values that every component must accept or refuse alike. Under `formatOnly`, a claim with the largest number of the format: every component reads it, and the contract refuses it as out of reach. The claims are **test data signed by a fake registry key**, because npm has not signed a claim version yet. [`contracts/npm-signature.json`](../contracts/npm-signature.json) holds a real npm signature. [`contracts/wycheproof-p256.json`](../contracts/wycheproof-p256.json) holds public P-256 test vectors, for the cryptography written by hand in `npm.rs` (`check_key`) and in the CLI's `signature.ts`. `check_key` refuses the two points of the curve whose first coordinate is zero, although they are valid keys: the signature it writes for them would have `r = 0`, which is never valid. Nobody is expected to hold their private keys.
