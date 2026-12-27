//! Storage lifetimes.

use soroban_sdk::{
    testutils::storage::{Instance as _, Persistent as _},
    BytesN,
};

use super::setup::*;
use crate::{limits::DAY, npm, storage::DataKey, Error};

#[test]
fn storage_outlives_the_refund_period() {
    let setup = Setup::new();
    let (payer, author) = (setup.payer(), setup.author("author"));
    setup.claim(PACKAGE, 1, &author).unwrap();
    setup.wait(30 * DAY);
    setup.fund(&payer, PACKAGE, 10);

    let env = &setup.env;
    env.as_contract(&setup.escrow.address, || {
        let longest = env.storage().max_ttl();
        assert_eq!(env.storage().instance().get_ttl(), longest);
        let id = npm::package_id(env, &setup.string(PACKAGE)).unwrap();
        let token = setup.token.clone();
        for key in [
            // Extended by the payment.
            DataKey::Claim(id.clone()),
            DataKey::Pot(id.clone(), token.clone()),
            DataKey::Deposit(id, token, payer.clone()),
        ] {
            assert_eq!(env.storage().persistent().get_ttl(&key), longest);
        }
    });

    // Long after every entry was archived, a restoring transaction finds the
    // money and the last sequence.
    setup.wait(2 * REFUND_PERIOD);
    assert_eq!(setup.claim(PACKAGE, 1, &author), Err(Error::StaleClaim));
    assert_eq!(setup.refund(&payer, PACKAGE), Ok(10));
}

#[test]
fn a_release_extends_the_contract_and_the_claim() {
    let setup = Setup::new();
    let author = setup.author("author");
    setup.fund(&setup.payer(), PACKAGE, 10);
    setup.claim(PACKAGE, 1, &author).unwrap();
    setup.wait(CLAIM_DELAY);
    setup.release(PACKAGE).unwrap();

    let env = &setup.env;
    env.as_contract(&setup.escrow.address, || {
        let longest = env.storage().max_ttl();
        assert_eq!(env.storage().instance().get_ttl(), longest);
        let claim = DataKey::Claim(npm::package_id(env, &setup.string(PACKAGE)).unwrap());
        assert_eq!(env.storage().persistent().get_ttl(&claim), longest);
    });
}

/// Returns how long the contract and an entry still last, in ledgers.
fn lifetimes(setup: &Setup, key: &DataKey) -> (u32, u32) {
    setup.env.as_contract(&setup.escrow.address, || {
        let storage = setup.env.storage();
        (
            storage.instance().get_ttl(),
            storage.persistent().get_ttl(key),
        )
    })
}

#[test]
fn a_claim_extends_the_contract_and_is_stored_for_as_long_as_possible() {
    let setup = Setup::new();
    let author = setup.author("author");
    let id = npm::package_id(&setup.env, &setup.string(PACKAGE)).unwrap();
    let claim = DataKey::Claim(id);
    // The first claim creates the entry, the second one replaces it.
    for sequence in [1, 2] {
        setup.claim(PACKAGE, sequence, &author).unwrap();
        assert_eq!(lifetimes(&setup, &claim), (MAX_ENTRY_TTL, MAX_ENTRY_TTL));
        setup.wait(30 * DAY);
        let aged = MAX_ENTRY_TTL - (30 * DAY / SECONDS_PER_LEDGER) as u32;
        assert_eq!(lifetimes(&setup, &claim), (aged, aged));
    }
}

#[test]
fn an_entry_is_extended_again_only_after_about_a_day() {
    let setup = Setup::new();
    let author = setup.author("author");
    let id = npm::package_id(&setup.env, &setup.string(PACKAGE)).unwrap();
    let claim = DataKey::Claim(id);
    setup.claim(PACKAGE, 1, &author).unwrap();

    // Each extension costs the caller rent: half a day is not worth one.
    setup.wait(DAY / 2);
    setup.claim(PACKAGE, 2, &author).unwrap();
    let aged = MAX_ENTRY_TTL - (DAY / 2 / SECONDS_PER_LEDGER) as u32;
    assert_eq!(lifetimes(&setup, &claim), (aged, aged));

    setup.wait(DAY / 2 + SECONDS_PER_LEDGER);
    setup.claim(PACKAGE, 3, &author).unwrap();
    assert_eq!(lifetimes(&setup, &claim), (MAX_ENTRY_TTL, MAX_ENTRY_TTL));
}

#[test]
fn a_refund_extends_the_contract_and_the_pot_but_not_the_claim() {
    let setup = Setup::new();
    let (payer, author) = (setup.payer(), setup.author("author"));
    setup.fund(&payer, PACKAGE, 10);
    setup.claim(PACKAGE, 1, &author).unwrap();
    setup.wait(3 * DAY);
    setup.refund(&payer, PACKAGE).unwrap();

    let id = npm::package_id(&setup.env, &setup.string(PACKAGE)).unwrap();
    let pot = DataKey::Pot(id.clone(), setup.token.clone());
    assert_eq!(lifetimes(&setup, &pot), (MAX_ENTRY_TTL, MAX_ENTRY_TTL));
    let aged = MAX_ENTRY_TTL - (3 * DAY / SECONDS_PER_LEDGER) as u32;
    assert_eq!(lifetimes(&setup, &DataKey::Claim(id)).1, aged);
}

#[test]
fn an_announced_key_extends_the_contract() {
    let setup = Setup::new();
    let key = BytesN::from_array(&setup.env, &public_key(&fake_key("next npm key")));
    let instance_ttl = || {
        setup.env.as_contract(&setup.escrow.address, || {
            setup.env.storage().instance().get_ttl()
        })
    };
    assert!(instance_ttl() < MAX_ENTRY_TTL);
    setup.escrow.announce_key(&key);
    assert_eq!(instance_ttl(), MAX_ENTRY_TTL);
}
