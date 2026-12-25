# Escrow contract

Reference for the callers of [`soroban/`](../soroban/src/lib.rs): the CLI and the web app. The contract keeps money under the name of an npm package until the package's author claims it.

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

- **A claim stands** until a larger `n` replaces it, even after a release. One publication is enough: the author does not publish again for later payments.
- **Money funded during or after a claim follows that claim.** If the delay is over, it can be released at once. Payers are protected by the delay only for claims that come after their payment, so an interface must show the standing claim before asking for money.
- **A release takes everything** that waits for one package in one token, from all payers. Each token is released on its own.
- **A refund takes everything** one payer has waiting for one package in one token.
- **A payout address that cannot receive the token** (no trustline, for example) makes `release` fail and changes nothing. The author can fix the account, or publish a larger `n` with another address. Otherwise payers can take the money back one refund period after the end of the delay.

A refund is possible when one of these is true, with `release_at = 0` if there is no claim:

- `now < release_at`: a claim's delay is running;
- `now >= max(funded_at, release_at) + refund_period`.

`funded_at` is the payer's latest payment for that package and token: paying again restarts the payer's own period, never another payer's.

## Functions

Amounts are in the token's smallest unit, times are ledger times in seconds, keys and signatures are bytes. "Authorization" is the address that must sign.

| Function | Authorization | Returns | Errors |
|---|---|---|---|
| `fund(payer: Address, token: Address, payments: Vec<Payment>)` | `payer` | nothing | 103, 106, 107, token |
| `claim(package: String, version: String, integrity: String, signature: BytesN<64>)` | none | `Claim` | 103, 104, 105, 108, host |
| `release(package: String, token: Address)` | none | `i128`, amount sent | 103, 109, 110, 111, token |
| `refund(payer: Address, package: String, token: Address)` | `payer` | `i128`, amount sent | 103, 112, 113, token |
| `announce_key(key: BytesN<65>)` | admin | `u64`, effective time | 102 |
| `get_claim(package: String)` | none | `Option<Claim>` | 103 |
| `balance(package: String, token: Address)` | none | `i128`, from all payers | 103 |
| `get_deposit(payer: Address, package: String, token: Address)` | none | `Option<Deposit>` | 103 |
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
| `package` | `name` or `@scope/name`, 214 characters at most. Each part has letters, digits and `-_.!~*'()`, and does not start with `.` or `_`. Capitals and punctuation exist in old npm names |
| `version` | `0.0.0-stellar.<n>.<address>`: `n` from 0 to 2^53 - 1 without leading zeros, then a `G...` address |
| `integrity` | `sha512-` and 88 base64 characters |
| `signature` | `r` then `s`, 32 bytes each, with `s` in the lower half. npm publishes DER and does not guarantee a low `s`: convert it first |

## Errors

| Code | Name | Meaning |
|---|---|---|
| 101 | `InvalidConfig` | A duration given at deployment is out of bounds |
| 102 | `InvalidKey` | The npm key does not start with `04` |
| 103 | `InvalidPackage` | Not a package name |
| 104 | `InvalidVersion` | Not a claim version |
| 105 | `InvalidIntegrity` | Not a SHA-512 integrity |
| 106 | `NoPayment` | The list of payments is empty |
| 107 | `InvalidAmount` | An amount is zero or negative |
| 108 | `StaleClaim` | A claim with this `n` or a larger one exists: replayed or older |
| 109 | `NoClaim` | Nobody claimed the package |
| 110 | `ClaimPending` | The delay is not over |
| 111 | `NothingToRelease` | Nothing waits for this package in this token |
| 112 | `NothingToRefund` | This payer has nothing there: never paid, refunded or released |
| 113 | `RefundLocked` | Not refundable at this time |

Two failures do not come from this list:

- `Error(Crypto, InvalidInput)`: the signature is not npm's for these values, or its `s` is high. An address with a wrong checksum also stops the call in the host, with another error.
- `Error(Contract, #n)` with `n` under 100: the token's own error. For Stellar assets, 10 is an insufficient balance and 13 a missing trustline.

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

Set at deployment, in seconds, and never changed afterwards. A testnet demo can shorten them, and must say so.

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

npm's current key is in [`contracts/npm-signature.json`](../contracts/npm-signature.json), in the form the contract takes (`contract.publicKey`), and at <https://registry.npmjs.org/-/npm/v1/keys>.

## Storage lifetimes

| Entry | Key | Kind |
|---|---|---|
| Configuration, npm keys | | instance |
| Standing claim | package hash | persistent |
| Money waiting | package hash, token | persistent |
| Deposit | package hash, token, payer | persistent |

Each call that writes an entry extends it to the longest lifetime the network allows, about 180 days. Funding a package also extends its claim, and every call except the read-only ones extends the contract itself.

An entry nobody touched for longer is archived, not deleted. The money and the last `n` are still there: the next transaction that needs the entry restores it, for a fee, when it is prepared by simulation. An archived entry is never read as missing, so an old claim cannot be replayed that way.

## Who is trusted

- **The admin** chooses npm's key at deployment and is the only one who can announce another. A dishonest admin could announce their own key and sign false claims. The announcement is public and waits for the rotation delay, then each false claim waits for the claim delay, during which payers can leave. The admin cannot touch the money, change the durations, replace the code or name another admin.
- **npm** signs what is published. Whoever controls a package's npm account can claim its money, and can block later claims by publishing the largest `n`.
- **The token**: a token contract that misreports transfers only affects the money held in that token.

After a rotation, versions signed with the old key are refused; the author publishes a larger `n`. Standing claims are not affected.

## Example data

[`contracts/claims.json`](../contracts/claims.json) holds claims, package names and malformed values that every component must accept or refuse alike. Its claims are **test data signed by a fake registry key**, because npm has not signed a claim version yet. [`contracts/npm-signature.json`](../contracts/npm-signature.json) holds a real npm signature.
