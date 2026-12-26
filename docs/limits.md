# Technical limits in detail

The [README](../README.md#limits) lists every limit. These three need more words.

## Two browser tabs

**Two browser tabs can act at the same instant.** If both sign the same refund or release, both can send it: the contract refuses the second, which costs a network fee at most. Payments are guarded by a browser lock and a note of the payment under way, which need HTTPS and access to site data. Without HTTPS there is no lock: two tabs that pay at the same instant could send the same payment twice. If the browser blocks site data there is neither: a second tab, or the same one after a reload, does not know about a payment whose result is still awaited and could send it again.

## Cryptography written by hand

**Two small pieces of cryptography are written by hand**, because no library we use does them. [`signature.ts`](../cli/src/core/signature.ts) turns npm's DER signatures into the form the contract takes, with the smaller of the two possible `s`. `check_key` in [`npm.rs`](../soroban/src/npm.rs) writes a signature that is valid for any key except two, which it [refuses](contract.md#example-data), to have the host check that a new npm key is on the curve. The browser, Node and the Stellar host do the verifications themselves. Both pieces are tested with [public vectors](../contracts/wycheproof-p256.json), a small part of [Project Wycheproof](https://github.com/C2SP/wycheproof)'s; no cryptographer has reviewed them.

## Known advisories

**Two known advisories remain in the Rust test dependencies**, [RUSTSEC-2026-0387](https://rustsec.org/advisories/RUSTSEC-2026-0387) and [RUSTSEC-2026-0620](https://rustsec.org/advisories/RUSTSEC-2026-0620). They come with Soroban's test host, which does not take the patched versions; the affected crates are not in the deployed contract. CI audits npm and Rust dependencies, and ignores only these two, [with the reasons](../soroban/.cargo/audit.toml).
