//! Bumptip escrow contract.
//!
//! Money waits here under the name of an npm package. The package's author is
//! meant to collect it by publishing a version whose number is a Stellar
//! address: npm accepted and signed one on 2026-12-27 (see `docs/npm-spike.md`).
//! Anyone can bring npm's signature over that version, and the money goes to
//! the address after a public delay during which payers can take it back.
//!
//! The interface, its errors, events and storage lifetimes are documented in
//! `docs/contract.md`.
#![no_std]

// The Wasm must stay the one on testnet (`wasmHash` in
// `contracts/deployments.json`). The compiler orders its output by symbol name,
// module path included, so renaming or splitting a module can change the hash.
// So can another Rust version than the one pinned in `rust-toolchain.toml`.
// CI compares the hash of its build with `wasmHash`, not with testnet itself.
mod contract_interface;
mod escrow;
mod limits;
mod npm;
mod storage;

pub use contract_interface::{
    Claim, Claimed, Config, Deposit, Error, Funded, KeyAnnounced, NextKey, Payment, Refunded,
    Released,
};
pub use escrow::{Escrow, EscrowClient};

#[cfg(test)]
extern crate std;
#[cfg(test)]
mod test;
