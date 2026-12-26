//! How far a claim's number can be from the standing one, and why: an owner who
//! recovers a stolen package must be able to take its claim back for good.

use super::setup::*;
use crate::{limits::MAX_CLAIM_STEP, Error};

/// The largest number the format allows.
const LARGEST: u64 = (1 << 53) - 1;

#[test]
fn a_first_claim_is_at_most_100() {
    let setup = Setup::new();
    let author = setup.author("author");
    for (package, sequence) in [("zero", 0), ("one", 1), ("hundred", 100)] {
        let claim = setup.claim(package, sequence, &author).unwrap();
        assert_eq!(claim.sequence, sequence);
    }
    for sequence in [101, LARGEST] {
        assert_eq!(
            setup.claim(PACKAGE, sequence, &author),
            Err(Error::ClaimOutOfReach)
        );
    }
    assert_eq!(setup.escrow.get_claim(&setup.string(PACKAGE)), None);
}

#[test]
fn the_next_claim_is_at_most_100_above_the_standing_one() {
    let setup = Setup::new();
    let author = setup.author("author");
    for (package, standing) in [("zero", 0), ("seven", 7), ("hundred", 100)] {
        let first = setup.claim(package, standing, &author).unwrap();
        for sequence in [standing + 101, LARGEST] {
            assert_eq!(
                setup.claim(package, sequence, &author),
                Err(Error::ClaimOutOfReach)
            );
        }
        // The refusals changed nothing.
        assert_eq!(
            setup.escrow.get_claim(&setup.string(package)),
            Some(first.clone())
        );
        assert_eq!(
            setup.claim(package, standing, &author),
            Err(Error::StaleClaim)
        );
        let next = setup.claim(package, standing + 100, &author).unwrap();
        assert_eq!(next.sequence, standing + MAX_CLAIM_STEP);
    }
}

/// A thief had the package for a while and hoarded versions. Now only the owner
/// can publish: each return of the thief uses up one of these versions.
#[test]
fn an_owner_takes_the_claim_back_for_good() {
    let setup = Setup::new();
    let (owner, thief) = (setup.author("owner"), setup.author("thief"));
    setup.fund(&setup.payer(), PACKAGE, 100);
    setup.claim(PACKAGE, 1, &owner).unwrap();
    assert_eq!(
        setup.claim(PACKAGE, LARGEST, &thief),
        Err(Error::ClaimOutOfReach)
    );
    setup.claim(PACKAGE, 2, &thief).unwrap();

    let hoarded = [50, 101, 150, LARGEST];
    let mut published = 0;
    let mut standing = 2;
    loop {
        published += 1;
        standing += 1;
        setup.claim(PACKAGE, standing, &owner).unwrap();
        setup.wait(CLAIM_DELAY - 1);
        // The thief comes back just before the end of the delay.
        let returned = hoarded
            .into_iter()
            .find(|&sequence| setup.claim(PACKAGE, sequence, &thief).is_ok());
        let Some(sequence) = returned else { break };
        standing = sequence;
        setup.wait(CLAIM_DELAY - 1);
        assert_eq!(setup.release(PACKAGE), Err(Some(Error::ClaimPending)));
    }
    assert!(published <= hoarded.len() + 1);

    // The owner stands above every version within reach, and the last is not.
    assert_eq!(standing, 151);
    for sequence in [2, 50, 101, 150] {
        assert_eq!(
            setup.claim(PACKAGE, sequence, &thief),
            Err(Error::StaleClaim)
        );
    }
    assert_eq!(
        setup.claim(PACKAGE, LARGEST, &thief),
        Err(Error::ClaimOutOfReach)
    );
    setup.wait(1);
    assert_eq!(setup.release(PACKAGE), Ok(100));
    assert_eq!((setup.held(&owner), setup.held(&thief)), (100, 0));
}

/// Anyone can submit any signed version, so each one in reach is a step to the
/// next: the owner's spare versions help the thief as well.
#[test]
fn versions_in_between_are_stepping_stones() {
    let setup = Setup::new();
    let (owner, thief) = (setup.author("owner"), setup.author("thief"));
    setup.claim(PACKAGE, 1, &owner).unwrap();
    assert_eq!(
        setup.claim(PACKAGE, 190, &thief),
        Err(Error::ClaimOutOfReach)
    );
    let spare = 90;
    setup.claim(PACKAGE, spare, &owner).unwrap();
    setup.claim(PACKAGE, 190, &thief).unwrap();
    // The owner climbs past it in the same way.
    setup.claim(PACKAGE, 191, &owner).unwrap();
}
