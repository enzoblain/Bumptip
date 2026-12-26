//! The values given at deployment.

use soroban_sdk::{testutils::Address as _, Address, BytesN, Env};

use super::setup::*;
use crate::{limits::DAY, Config, Escrow, EscrowClient};

/// Half of the keys need the other form of the signature `check_key` writes.
#[test]
fn accepts_any_key_on_the_curve() {
    let setup = Setup::with_key(&hex(&express()["contract"], "publicKey"));
    for label in ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"] {
        let key = BytesN::from_array(&setup.env, &public_key(&fake_key(label)));
        setup.escrow.announce_key(&key);
    }
}

/// Public vectors of Project Wycheproof, with keys of extreme coordinates.
#[test]
fn agrees_with_the_wycheproof_points() {
    let setup = Setup::new();
    let data = shared(include_str!("../../../contracts/wycheproof-p256.json"));
    for vector in data["points"].as_array().unwrap() {
        let point: [u8; 65] = hex(vector, "point");
        let key = BytesN::from_array(&setup.env, &point);
        // The two points whose first coordinate is zero are the only ones on
        // the curve that are refused: no signature has `r = 0`.
        let expected = text(vector, "result") == "valid" && point[1..33] != [0; 32];
        assert_eq!(
            setup.escrow.try_announce_key(&key).is_ok(),
            expected,
            "{}: {}",
            vector["tcId"],
            text(vector, "comment")
        );
    }
}

#[test]
fn checks_the_values_given_at_deployment() {
    let deploy = |key: [u8; 65], claim: u64, refund: u64, rotation: u64| {
        let env = Env::default();
        let admin = Address::generate(&env);
        let arguments = (
            &admin,
            BytesN::from_array(&env, &key),
            claim,
            refund,
            rotation,
        );
        let register = || env.register(Escrow, arguments);
        let id = std::panic::catch_unwind(std::panic::AssertUnwindSafe(register)).ok()?;
        Some(
            EscrowClient::new(&env, &id).config() == {
                Config {
                    admin,
                    claim_delay: claim,
                    refund_period: refund,
                    rotation_delay: rotation,
                }
            },
        )
    };
    let key = public_key(&fake_registry_key());
    assert_eq!(deploy(key, 60, 60, 60), Some(true));
    assert_eq!(deploy(key, 30 * DAY, 366 * DAY, 90 * DAY), Some(true));

    assert_eq!(deploy([2; 65], 60, 60, 60), None);
    // On the curve, then not: one bit of the second coordinate changes.
    let mut off_curve = key;
    off_curve[64] ^= 1;
    assert_eq!(deploy(off_curve, 60, 60, 60), None);
    for (claim, refund, rotation) in [
        (59, 60, 60),
        (30 * DAY + 1, 366 * DAY, 60),
        (61, 60, 60),
        (60, 366 * DAY + 1, 60),
        (60, 60, 59),
        (60, 60, 90 * DAY + 1),
        (u64::MAX, u64::MAX, u64::MAX),
    ] {
        assert_eq!(deploy(key, claim, refund, rotation), None);
    }
}
