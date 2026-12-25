extern crate std;

use serde_json::Value;
use soroban_sdk::{Bytes, BytesN, Env};
use std::vec::Vec;

use crate::{Escrow, EscrowClient};

/// Reads one contract argument from the example data shared with the scripts.
fn example(field: &str) -> Vec<u8> {
    let data: Value =
        serde_json::from_str(include_str!("../../contracts/npm-signature.json")).unwrap();
    let hex = data["contract"][field].as_str().unwrap();
    (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
        .collect()
}

fn is_accepted(message: &[u8], signature: &[u8]) -> bool {
    let env = Env::default();
    let client = EscrowClient::new(&env, &env.register(Escrow, ()));
    client
        .try_verify_npm_signature(
            &BytesN::from_array(&env, &example("publicKey").try_into().unwrap()),
            &Bytes::from_slice(&env, message),
            &BytesN::from_array(&env, &signature.try_into().unwrap()),
        )
        .is_ok()
}

#[test]
fn accepts_a_real_npm_signature() {
    assert!(is_accepted(&example("message"), &example("signature")));
}

#[test]
fn refuses_an_altered_message() {
    let mut message = example("message");
    message[0] ^= 1;
    assert!(!is_accepted(&message, &example("signature")));
}

#[test]
fn refuses_a_high_s_signature() {
    assert!(!is_accepted(
        &example("message"),
        &example("highSSignature")
    ));
}
