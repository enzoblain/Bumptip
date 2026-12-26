//! Payments, and the claims they follow.

use soroban_sdk::{testutils::Events as _, token::StellarAssetClient, vec};

use super::setup::*;
use crate::{limits::DAY, Error};

#[test]
fn funds_several_packages_in_one_transfer() {
    let setup = Setup::new();
    let payer = setup.payer();
    setup.escrow.fund(
        &payer,
        &setup.token,
        &vec![
            &setup.env,
            setup.payment("left", 10),
            setup.payment("@scope/right", 20),
            setup.payment("left", 5),
        ],
    );
    let events = setup.env.events().all();
    let transfers = events.filter_by_contract(&setup.token);
    let ours = events.filter_by_contract(&setup.escrow.address);
    assert_eq!((transfers.events().len(), ours.events().len()), (1, 3));

    assert_eq!(setup.waiting("left"), 15);
    assert_eq!(setup.waiting("@scope/right"), 20);
    assert_eq!(setup.waiting("right"), 0);
    assert_eq!(setup.held(&setup.escrow.address), 35);
}

#[test]
fn refuses_an_invalid_funding_as_a_whole() {
    let setup = Setup::new();
    let payer = setup.payer();
    let fund = |payments| {
        setup
            .escrow
            .try_fund(&payer, &setup.token, &payments)
            .map(Result::unwrap)
            .map_err(Result::ok)
    };
    let good = setup.payment("left", 10);
    let env = &setup.env;
    assert_eq!(fund(vec![env]), Err(Some(Error::NoPayment)));
    for amount in [0, -1] {
        assert_eq!(
            fund(vec![env, good.clone(), setup.payment("right", amount)]),
            Err(Some(Error::InvalidAmount))
        );
    }
    assert_eq!(
        fund(vec![env, good.clone(), setup.payment("not a name", 1)]),
        Err(Some(Error::InvalidPackage))
    );
    // More than the payer has, then more than an amount can hold.
    assert_eq!(fund(vec![env, setup.payment("left", 1001)]), Err(None));
    assert_eq!(
        fund(vec![env, good, setup.payment("right", i128::MAX)]),
        Err(None)
    );
    assert_eq!(setup.waiting("left"), 0);
    assert_eq!(setup.held(&payer), 1000);
}

#[test]
fn money_funded_during_or_after_a_claim_follows_it() {
    let setup = Setup::new();
    let author = setup.author("author");
    setup.claim(PACKAGE, 1, &author).unwrap();
    setup.wait(CLAIM_DELAY - 1);
    setup.fund(&setup.payer(), PACKAGE, 10);
    setup.wait(1);
    assert_eq!(setup.release(PACKAGE), Ok(10));

    let late = setup.payer();
    setup.fund(&late, PACKAGE, 20);
    assert_eq!(setup.refund(&late, PACKAGE), Err(Some(Error::RefundLocked)));
    assert_eq!(setup.release(PACKAGE), Ok(20));
    assert_eq!(setup.held(&author), 30);
}

#[test]
fn money_funded_after_the_delay_has_its_own_refund_period() {
    let setup = Setup::new();
    let payer = setup.payer();
    setup
        .claim(PACKAGE, 1, &author_address(&setup.env, "author"))
        .unwrap();
    setup.wait(CLAIM_DELAY + DAY);
    setup.fund(&payer, PACKAGE, 10);
    setup.wait(REFUND_PERIOD - 1);
    assert_eq!(
        setup.refund(&payer, PACKAGE),
        Err(Some(Error::RefundLocked))
    );
    setup.wait(1);
    assert_eq!(setup.refund(&payer, PACKAGE), Ok(10));
}

#[test]
fn keeps_payers_tokens_and_packages_apart() {
    let setup = Setup::new();
    let (first, second, author) = (setup.payer(), setup.payer(), setup.author("author"));
    let other_token = new_token(&setup.env).address();
    setup.mint(&other_token, &first);
    setup.fund(&first, PACKAGE, 100);
    setup.fund(&second, PACKAGE, 50);
    setup.fund(&first, "another-package", 7);
    let name = setup.string(PACKAGE);
    setup.escrow.fund(
        &first,
        &other_token,
        &vec![&setup.env, setup.payment(PACKAGE, 9)],
    );

    setup.claim(PACKAGE, 1, &author).unwrap();
    assert_eq!(setup.refund(&second, PACKAGE), Ok(50));
    setup.wait(CLAIM_DELAY);
    assert_eq!(setup.release(PACKAGE), Ok(100));
    assert_eq!(setup.escrow.balance(&name, &other_token), 9);
    assert_eq!(setup.waiting("another-package"), 7);

    // The author opens a trustline, then collects the other token.
    StellarAssetClient::new(&setup.env, &other_token).trust(&author);
    assert_eq!(setup.escrow.release(&name, &other_token), 9);
}

#[test]
fn an_address_that_cannot_receive_blocks_only_its_own_release() {
    let setup = Setup::new();
    let (payer, unready) = (setup.payer(), setup.account("unready"));
    setup.fund(&payer, PACKAGE, 40);
    setup.claim(PACKAGE, 1, &unready).unwrap();
    setup.wait(CLAIM_DELAY);
    assert_eq!(setup.release(PACKAGE), Err(None));
    assert_eq!(setup.waiting(PACKAGE), 40);
    assert_eq!(
        setup.refund(&payer, PACKAGE),
        Err(Some(Error::RefundLocked))
    );

    // Never fixed: the money goes back a refund period after the delay.
    setup.wait(REFUND_PERIOD - 1);
    assert_eq!(
        setup.refund(&payer, PACKAGE),
        Err(Some(Error::RefundLocked))
    );
    setup.wait(1);
    assert_eq!(setup.refund(&payer, PACKAGE), Ok(40));

    // Fixed: the same claim is still good.
    setup.fund(&payer, PACKAGE, 40);
    StellarAssetClient::new(&setup.env, &setup.token).trust(&unready);
    assert_eq!(setup.release(PACKAGE), Ok(40));
}
