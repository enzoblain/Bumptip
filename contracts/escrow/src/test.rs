use soroban_sdk::{Bytes, BytesN, Env};

use crate::{Escrow, EscrowClient};

// Real registry data for express@5.3.0, as printed by
// `npm run spike:check -- express@5.3.0`.
const MESSAGE: &[u8] = b"express@5.3.0:sha512-qCqy1xSoaugxOD4IVHb1ZWdkvCF2W3aE2okKouWj8VwJ+ztskSiXoBnCSJqfKT+cVPJhuJqe9YLbY425+Zh00g==";
const PUBLIC_KEY: &str = "0463a61aed6fbeeda50fcef313adecc7e98731ddcf8738a60270d1b26c9652089abf7dded06bcbae00ab5d224510b5088428446102613994c30984ff0e90339ada";
const SIGNATURE: &str = "21f19b9437a2e324452bcfcc12f871dd5ed629cd5788ef984b24725374a4b97900d83e5373cc785751779a6caf03e715809b3ac90886c0e353e38246fb25f6f4";
/// The same signature with `s` replaced by `n - s`: valid ECDSA, but not low-S.
const HIGH_S_SIGNATURE: &str = "21f19b9437a2e324452bcfcc12f871dd5ed629cd5788ef984b24725374a4b979ff27c1ab8c3387a9ae88659350fc18ea3c4bbfe49e90dda19fd6487c013d2e5d";

fn hex<const N: usize>(env: &Env, text: &str) -> BytesN<N> {
    let mut bytes = [0; N];
    assert_eq!(text.len(), 2 * N);
    for (i, byte) in bytes.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[2 * i..2 * i + 2], 16).unwrap();
    }
    BytesN::from_array(env, &bytes)
}

fn is_accepted(message: &[u8], signature: &str) -> bool {
    let env = Env::default();
    let client = EscrowClient::new(&env, &env.register(Escrow, ()));
    client
        .try_verify_npm_signature(
            &hex(&env, PUBLIC_KEY),
            &Bytes::from_slice(&env, message),
            &hex(&env, signature),
        )
        .is_ok()
}

#[test]
fn accepts_a_real_npm_signature() {
    assert!(is_accepted(MESSAGE, SIGNATURE));
}

#[test]
fn refuses_an_altered_message() {
    let mut message = [0; MESSAGE.len()];
    message.copy_from_slice(MESSAGE);
    message[0] = b'E';
    assert!(!is_accepted(&message, SIGNATURE));
}

#[test]
fn refuses_a_high_s_signature() {
    assert!(!is_accepted(MESSAGE, HIGH_S_SIGNATURE));
}
