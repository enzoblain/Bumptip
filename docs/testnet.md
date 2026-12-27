# Testnet: demo, lifetimes and recorded example

## The demo

```bash
npm ci
npm run demo
```

It needs Node 22.18 or later and a connection, nothing else: no key, account, Rust or stellar CLI. It takes about 2 minutes, 1 minute of which is the claim delay of the test contract. It creates two throwaway accounts funded by friendbot, whose keys stay in memory and are never printed, and exits with 1 as soon as something does not happen as expected.

| Step | Data | What it checks |
|---|---|---|
| Check npm's real signature | **Real** npm data, `express@5.3.0` | The signature is valid off chain, the file matches, the `npm` escrow trusts the same key, and a contract accepts the signature |
| Pay two packages | Test data | One transaction puts 5 XLM aside for each |
| Refusal 1: address replaced | Test data | `Error(Crypto, InvalidInput)`: the signature does not cover another address |
| Refusal 2: another package's name | Test data | `Error(Crypto, InvalidInput)`: the signature does not cover another package, even one that holds money |
| Claim one of them | Test data | The contract records the author's address |
| Refusal 3: same number replayed | Test data | `Error(Contract, #8808)`: a claim needs a larger number each time |
| Send the money to its author | Test data | After the delay, the author's address receives everything, although its account did not exist; the other package keeps its money |

"Test data" means that a **fake** registry key, which anyone can use, signs the claims, and that they go to the separate `test` contract. The transactions are real testnet transactions. The demo does not show a claim signed by npm: there is [a real one](npm-spike.md), of a package of our own. `express@5.3.0` is not a claim, so the escrow would refuse it whatever its signature: a separate contract without money, `signatureCheck`, makes the same check on it.

### How refusals are proven

A simulation refuses these calls first, and wallets stop there: nothing would be left to look at. The demo sends them anyway, so that each refusal is a **failed transaction** that anyone can open in an explorer. Three things must hold:

1. the simulation gives the expected error;
2. the network runs the transaction, and the contract stops it: not a lack of fee or resources, which the demo takes from the genuine claim;
3. the error in the transaction's log is the expected one, when the server gives logs, as the default one does.

The explorer shows "Failed" and the arguments, **not the reason**: it is only in the Stellar server's log, which the demo reads and prints next to each link. Servers keep that log for about 7 days.

### When testnet is busy

Requests to friendbot, npm and the Stellar server are tried again a few times, with longer and longer pauses, and a busy server is never taken for a missing account. A transaction that a busy server turns away is sent again, the very same one. Once it was sent, or may have been, it is followed to its end and never replaced by another one. If the demo stops, it lists the transactions already sent. Times come from the network, so a wrong clock on your computer does not matter. `STELLAR_RPC_URL` selects another testnet server.

Every run uses new package names: anyone could claim a known one with the fake key. The money of the second package stays in the test contract.

## The code on testnet

The signature check is a build of commit 962be9b (hash `36d36d5d…14c2`). Both escrows run the code of this repository: `npm run build` (stellar CLI 28.1.0, and Rust 1.97.1, pinned in [`rust-toolchain.toml`](../soroban/rust-toolchain.toml)) gives the Wasm hash `dce08ca4…68d8` recorded in [`deployments.json`](../contracts/deployments.json), on macOS (arm64) and on Linux (x86-64), where [CI](../.github/workflows/ci.yml) checks it. Another Rust version gives another hash. CI does not read testnet; `stellar contract fetch --network testnet --id <contract>` returned a file with that SHA-256 on 2026-12-26.

The escrows deployed before 2026-12-26, without the limit on claim numbers, are left as they are and still hold test money.

## Until when the contracts last

Testnet archives what nobody extends. `npm run lifetimes` shows the dates; it needs no key. Read and extended on **2026-12-26**:

| Entries | Kept until |
|---|---|
| Code and instance of the `npm` and `test` escrows, and of `signatureCheck` | 2027-06-24 |
| Claims, money and deposits of every package (21 entries) | 2027-06-24 |
| XLM and USDC balances of the escrows, kept by the token contracts | 2027-06-24 |

The [extension](https://stellar.expert/explorer/testnet/tx/64b9096e10f7f2fb33cd24cc9d1fc688ff1e3547d07c8a1a2dfd9d9be5947e1d) went to the network's maximum, 3,110,400 ledgers or about 180 days. The dates assume a ledger every 5 seconds. To extend again, **before 2027-06-24**, with any funded testnet identity:

```bash
STELLAR_IDENTITY=<identity> npm run lifetimes -- --extend
```

It always looks at the escrows' balances of XLM and USDC, and finds packages through the events of the last 7 days. Older ones are not listed, but the escrow extended them to the maximum when they last changed. The stellar CLI can also extend one contract, instance then code:

```bash
stellar contract extend --network testnet --source <identity> --ledgers-to-extend 3110399 --id <contract>
stellar contract extend --network testnet --source <identity> --ledgers-to-extend 3110399 --wasm-hash <hash>
```

**A testnet reset erases everything, whatever these dates.** Resets happen 2 to 4 times a year and are announced two weeks ahead. On 2026-12-25, [Stellar's documentation](https://developers.stellar.org/docs/networks#testnet-and-futurenet-data-reset) listed none left in 2026 and gave no date for 2027. After one: deploy the contracts again, update [`contracts/deployments.json`](../contracts/deployments.json), then record the example again.

## The recorded example

The web app links to a complete claim, `bumptip-recorded-claim`, made with test data. Stellar servers forget its events after 7 days, so [`contracts/recorded-claim.json`](../contracts/recorded-claim.json) keeps its transactions. The site shows its steps from this file, says so, and marks as "recorded" the activity that servers no longer list.

It is a record of what happened, not of what the contract holds. Anyone can sign with the fake key, so anyone can replace this claim, pay the package or send its money. The site shows the recorded claim and its steps whatever claim stands now, and says beside them which one does. What others do adds lines to the activity without hiding the recorded ones. The file only counts for the contract it was recorded on.

`npm run record-example` makes the example and writes the file. It works once per test contract, while nobody has claimed the package there.
