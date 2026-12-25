//! Bumptip escrow contract.
//!
//! For now it only holds the check every claim relies on: the npm registry's
//! signature over a published version.
#![no_std]

use soroban_sdk::{contract, contractimpl, Bytes, BytesN, Env};

#[contract]
pub struct Escrow;

#[contractimpl]
impl Escrow {
    /// Checks an npm registry signature and traps if it is not valid.
    ///
    /// - `public_key`: the registry's P-256 key, as an uncompressed SEC1 point.
    /// - `message`: the text npm signs, `<name>@<version>:<integrity>`.
    /// - `signature`: `r || s`. The host only accepts the low-S form, which npm
    ///   does not guarantee, so callers normalize `s` first.
    pub fn verify_npm_signature(
        env: Env,
        public_key: BytesN<65>,
        message: Bytes,
        signature: BytesN<64>,
    ) {
        let digest = env.crypto().sha256(&message);
        env.crypto()
            .secp256r1_verify(&public_key, &digest, &signature);
    }
}

#[cfg(test)]
mod test;
