//! When payers can take their money back.

use soroban_sdk::vec;

use super::setup::*;
use crate::{limits::DAY, Error, Refunded};

#[test]
fn payers_can_leave_during_the_delay() {
    let setup = Setup::new();
    let (payer, author) = (setup.payer(), setup.author("author"));
    setup.fund(&payer, PACKAGE, 60);
    assert_eq!(
        setup.refund(&payer, PACKAGE),
        Err(Some(Error::RefundLocked))
    );

    setup.claim(PACKAGE, 1, &author).unwrap();
    setup.wait(CLAIM_DELAY - 1);
    assert_eq!(setup.refund(&payer, PACKAGE), Ok(60));
    setup.assert_last_event(Refunded {
        package: setup.string(PACKAGE),
        payer: payer.clone(),
        token: setup.token.clone(),
        amount: 60,
    });
    assert_eq!(setup.held(&payer), 1000);
    assert_eq!(
        setup.refund(&payer, PACKAGE),
        Err(Some(Error::NothingToRefund))
    );
    setup.wait(1);
    assert_eq!(setup.release(PACKAGE), Err(Some(Error::NothingToRelease)));
}

#[test]
fn unclaimed_money_goes_back_after_the_refund_period() {
    let setup = Setup::new();
    let (payer, late) = (setup.payer(), setup.payer());
    setup.fund(&payer, PACKAGE, 60);
    setup.wait(DAY);
    // A second payment restarts the payer's own period, not the others'.
    setup.fund(&payer, PACKAGE, 5);
    setup.wait(DAY);
    setup.fund(&late, PACKAGE, 10);

    setup.wait(REFUND_PERIOD - DAY - 1);
    assert_eq!(
        setup.refund(&payer, PACKAGE),
        Err(Some(Error::RefundLocked))
    );
    setup.wait(1);
    assert_eq!(setup.refund(&late, PACKAGE), Err(Some(Error::RefundLocked)));
    assert_eq!(setup.refund(&payer, PACKAGE), Ok(65));
    setup.wait(DAY);
    assert_eq!(setup.refund(&late, PACKAGE), Ok(10));
}

#[test]
fn a_released_deposit_cannot_be_refunded_from_later_money() {
    let setup = Setup::new();
    let (paid, later, author) = (setup.payer(), setup.payer(), setup.author("author"));
    setup.fund(&paid, PACKAGE, 30);
    setup.claim(PACKAGE, 1, &author).unwrap();
    setup.wait(CLAIM_DELAY);
    setup.release(PACKAGE).unwrap();
    setup.fund(&later, PACKAGE, 30);

    // During a new delay, where refunds are open.
    setup.claim(PACKAGE, 2, &author).unwrap();
    let name = setup.string(PACKAGE);
    assert_eq!(setup.escrow.get_deposit(&paid, &name, &setup.token), None);
    assert_eq!(
        setup.refund(&paid, PACKAGE),
        Err(Some(Error::NothingToRefund))
    );
    // Paying again starts from zero.
    setup.fund(&paid, PACKAGE, 1);
    assert_eq!(setup.refund(&paid, PACKAGE), Ok(1));
    assert_eq!(setup.refund(&later, PACKAGE), Ok(30));
}

#[test]
fn only_the_payer_can_fund_or_refund() {
    let setup = Setup::new();
    let (payer, author) = (setup.payer(), setup.author("author"));
    setup.fund(&payer, PACKAGE, 10);
    setup.claim(PACKAGE, 1, &author).unwrap();
    setup.env.set_auths(&[]);
    assert_eq!(setup.refund(&payer, PACKAGE), Err(None));
    let payments = vec![&setup.env, setup.payment(PACKAGE, 1)];
    assert!(setup
        .escrow
        .try_fund(&payer, &setup.token, &payments)
        .is_err());
}
