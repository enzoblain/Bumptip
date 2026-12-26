//! Storage lifetimes.

use soroban_sdk::testutils::storage::{Instance as _, Persistent as _};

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
