//! Who gets the money, when, and which claims are refused.

use std::format;

use super::setup::*;
use crate::{Claim, Claimed, Error, Funded, Released};

#[test]
fn pays_the_signed_address_after_the_delay() {
    let setup = Setup::new();
    let (payer, author) = (setup.payer(), setup.author("author"));
    setup.fund(&payer, PACKAGE, 300);
    setup.assert_last_event(Funded {
        package: setup.string(PACKAGE),
        payer: payer.clone(),
        token: setup.token.clone(),
        amount: 300,
    });
    assert_eq!(setup.release(PACKAGE), Err(Some(Error::NoClaim)));

    let claim = setup.claim(PACKAGE, 1, &author).unwrap();
    setup.assert_last_event(Claimed {
        package: setup.string(PACKAGE),
        sequence: 1,
        payout: author.clone(),
        release_at: START + CLAIM_DELAY,
    });
    assert_eq!(
        claim,
        Claim {
            sequence: 1,
            payout: author.clone(),
            release_at: START + CLAIM_DELAY
        }
    );
    assert_eq!(setup.escrow.get_claim(&setup.string(PACKAGE)), Some(claim));

    setup.wait(CLAIM_DELAY - 1);
    assert_eq!(setup.release(PACKAGE), Err(Some(Error::ClaimPending)));
    setup.wait(1);
    assert_eq!(setup.release(PACKAGE), Ok(300));
    setup.assert_last_event(Released {
        package: setup.string(PACKAGE),
        token: setup.token.clone(),
        payout: author.clone(),
        amount: 300,
    });
    assert_eq!(setup.held(&author), 300);
    assert_eq!(setup.held(&setup.escrow.address), 0);
    assert_eq!(setup.release(PACKAGE), Err(Some(Error::NothingToRelease)));
}

#[test]
fn claim_and_release_need_nobody_s_authorization() {
    let setup = Setup::new();
    let author = setup.author("author");
    setup.fund(&setup.payer(), PACKAGE, 10);
    setup.env.set_auths(&[]);
    setup.claim(PACKAGE, 1, &author).unwrap();
    setup.wait(CLAIM_DELAY);
    assert_eq!(setup.release(PACKAGE), Ok(10));
}

#[test]
fn refuses_a_signature_over_anything_else() {
    let setup = Setup::new();
    let author = author_address(&setup.env, "author");
    let thief = author_address(&setup.env, "thief");
    let version = claim_version(1, &author);
    let message = format!("{PACKAGE}@{version}:{INTEGRITY}");
    let signature = sign(&fake_registry_key(), &message);
    let other_integrity = INTEGRITY.replace("qCqy", "qCqz");

    let stopped_by_host = Err(None);
    let submit = |package: &str, version: &str, integrity: &str, signature: &[u8; 64]| {
        setup.submit(package, version, integrity, signature)
    };
    // Wrong name, scope included.
    assert_eq!(
        submit("bumptip-examplf", &version, INTEGRITY, &signature),
        stopped_by_host
    );
    assert_eq!(
        submit("@bumptip/example", &version, INTEGRITY, &signature),
        stopped_by_host
    );
    // Another address, another sequence, another tarball.
    assert_eq!(
        submit(PACKAGE, &claim_version(1, &thief), INTEGRITY, &signature),
        stopped_by_host
    );
    assert_eq!(
        submit(PACKAGE, &claim_version(2, &author), INTEGRITY, &signature),
        stopped_by_host
    );
    assert_eq!(
        submit(PACKAGE, &version, &other_integrity, &signature),
        stopped_by_host
    );
    // The same signature with a high S.
    assert_eq!(
        submit(PACKAGE, &version, INTEGRITY, &high_s(&signature)),
        stopped_by_host
    );
    // A valid signature, by a key the contract does not hold.
    assert_eq!(
        submit(
            PACKAGE,
            &version,
            INTEGRITY,
            &sign(&fake_key("someone else"), &message)
        ),
        stopped_by_host
    );

    assert_eq!(setup.escrow.get_claim(&setup.string(PACKAGE)), None);
    assert!(submit(PACKAGE, &version, INTEGRITY, &signature).is_ok());
}

#[test]
fn refuses_an_address_with_one_altered_letter() {
    let setup = Setup::new();
    let version = claim_version(1, &author_address(&setup.env, "author"));
    let position = version.len() - 20;
    let letter = if &version[position..=position] == "A" {
        "B"
    } else {
        "A"
    };
    let mut altered = version.clone();
    altered.replace_range(position..=position, letter);
    // Even signed: the address checksum does not match.
    let signature = sign(
        &fake_registry_key(),
        &format!("{PACKAGE}@{altered}:{INTEGRITY}"),
    );
    assert_eq!(
        setup.submit(PACKAGE, &altered, INTEGRITY, &signature),
        Err(None)
    );
}

#[test]
fn refuses_replayed_and_older_sequences() {
    let setup = Setup::new();
    let (author, other) = (setup.author("author"), setup.author("other"));
    setup.claim(PACKAGE, 5, &author).unwrap();

    assert_eq!(setup.claim(PACKAGE, 5, &author), Err(Error::StaleClaim));
    assert_eq!(setup.claim(PACKAGE, 5, &other), Err(Error::StaleClaim));
    assert_eq!(setup.claim(PACKAGE, 4, &other), Err(Error::StaleClaim));

    // Still refused once the claim was paid.
    setup.fund(&setup.payer(), PACKAGE, 10);
    setup.wait(CLAIM_DELAY);
    setup.release(PACKAGE).unwrap();
    assert_eq!(setup.claim(PACKAGE, 5, &author), Err(Error::StaleClaim));

    // Each package counts on its own.
    assert!(setup.claim("another-package", 0, &author).is_ok());
}

#[test]
fn a_larger_sequence_replaces_a_claim_and_restarts_the_delay() {
    let setup = Setup::new();
    let (payer, thief, author) = (setup.payer(), setup.author("thief"), setup.author("author"));
    setup.fund(&payer, PACKAGE, 100);
    setup.claim(PACKAGE, 1, &thief).unwrap();

    setup.wait(CLAIM_DELAY - 1);
    setup.claim(PACKAGE, 2, &author).unwrap();
    setup.wait(CLAIM_DELAY - 1);
    assert_eq!(setup.release(PACKAGE), Err(Some(Error::ClaimPending)));
    setup.wait(1);
    assert_eq!(setup.release(PACKAGE), Ok(100));
    assert_eq!((setup.held(&thief), setup.held(&author)), (0, 100));
}
