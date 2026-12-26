//! npm key rotation.

use soroban_sdk::BytesN;
use std::format;

use super::setup::*;
use crate::{Error, KeyAnnounced, NextKey};

#[test]
fn an_announced_key_replaces_the_current_one_after_the_delay() {
    let setup = Setup::new();
    let env = &setup.env;
    let author = author_address(env, "author");
    let new = fake_key("bumptip fake rotated npm key");
    let (old_bytes, new_bytes) = (
        BytesN::from_array(env, &public_key(&fake_registry_key())),
        BytesN::from_array(env, &public_key(&new)),
    );
    let claim_with_new = |sequence| {
        let version = claim_version(sequence, &author);
        let signature = sign(&new, &format!("{PACKAGE}@{version}:{INTEGRITY}"));
        setup.submit(PACKAGE, &version, INTEGRITY, &signature)
    };

    let effective_at = START + ROTATION_DELAY;
    assert_eq!(setup.escrow.announce_key(&new_bytes), effective_at);
    assert_eq!(env.auths()[0].0, setup.admin);
    setup.escrow.announce_key(&new_bytes);
    setup.assert_last_event(KeyAnnounced {
        key: new_bytes.clone(),
        effective_at,
    });
    assert_eq!(
        setup.escrow.next_npm_key(),
        Some(NextKey {
            key: new_bytes.clone(),
            effective_at
        })
    );
    assert_eq!(setup.escrow.npm_key(), old_bytes);

    setup.wait(ROTATION_DELAY - 1);
    assert_eq!(claim_with_new(1), Err(None));
    setup.claim(PACKAGE, 1, &author).unwrap();

    setup.wait(1);
    assert!(claim_with_new(2).is_ok());
    let version = claim_version(3, &author);
    let old_signature = sign(
        &fake_registry_key(),
        &format!("{PACKAGE}@{version}:{INTEGRITY}"),
    );
    assert_eq!(
        setup.submit(PACKAGE, &version, INTEGRITY, &old_signature),
        Err(None)
    );
    assert_eq!(setup.escrow.npm_key(), new_bytes);
    assert_eq!(setup.escrow.next_npm_key(), None);
}

#[test]
fn a_new_announcement_replaces_the_pending_one_only() {
    let setup = Setup::new();
    let env = &setup.env;
    let key = |label| BytesN::from_array(env, &public_key(&fake_key(label)));
    let current = setup.escrow.npm_key();

    setup.escrow.announce_key(&key("mistake"));
    setup.wait(ROTATION_DELAY - 1);
    setup.escrow.announce_key(&current);
    setup.wait(ROTATION_DELAY);
    assert_eq!(setup.escrow.npm_key(), current);

    // An effective key is not undone by the next announcement.
    setup.escrow.announce_key(&key("second"));
    setup.wait(ROTATION_DELAY);
    setup.escrow.announce_key(&key("third"));
    assert_eq!(setup.escrow.npm_key(), key("second"));
}

#[test]
fn only_the_admin_can_announce_a_valid_key() {
    let setup = Setup::new();
    let compressed_prefix = BytesN::from_array(&setup.env, &[2; 65]);
    assert_eq!(
        setup.escrow.try_announce_key(&compressed_prefix),
        Err(Ok(Error::InvalidKey))
    );
    let off_curve = BytesN::from_array(&setup.env, &[4; 65]);
    assert!(matches!(
        setup.escrow.try_announce_key(&off_curve),
        Err(Err(_))
    ));
    let key = setup.escrow.npm_key();
    setup.env.set_auths(&[]);
    assert!(setup.escrow.try_announce_key(&key).is_err());
}
