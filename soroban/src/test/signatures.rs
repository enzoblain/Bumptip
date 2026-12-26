//! What npm signed, and how strictly the arguments of a claim are read.

use soroban_sdk::BytesN;
use std::{format, string::ToString};

use super::setup::*;
use crate::{npm, Error};

/// Checks express's signature against the key stored in the contract. Express
/// is not a claim, so this calls the check `claim` relies on directly.
fn is_npm_signature(npm_key: &[u8; 65], name: &str, version: &str, signature: &[u8; 64]) -> bool {
    let setup = Setup::with_key(npm_key);
    let env = &setup.env;
    let check = || {
        env.as_contract(&setup.escrow.address, || {
            npm::verify_signature(
                env,
                &setup.string(name),
                &setup.string(version),
                &setup.string(text(&express()["published"], "integrity")),
                &BytesN::from_array(env, signature),
            )
            .unwrap()
        })
    };
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(check)).is_ok()
}

#[test]
fn checks_a_real_npm_signature() {
    let data = express();
    let key = hex(&data["contract"], "publicKey");
    let signature = hex(&data["contract"], "signature");
    let high_s = hex(&data["contract"], "highSSignature");
    let foreign_key = public_key(&fake_registry_key());

    assert!(is_npm_signature(&key, "express", "5.3.0", &signature));
    assert!(!is_npm_signature(&key, "expresz", "5.3.0", &signature));
    assert!(!is_npm_signature(&key, "express", "5.3.1", &signature));
    assert!(!is_npm_signature(&key, "express", "5.3.0", &high_s));
    assert!(!is_npm_signature(
        &foreign_key,
        "express",
        "5.3.0",
        &signature
    ));
}

#[test]
fn a_real_npm_version_that_is_not_a_claim_is_refused() {
    let data = express();
    let setup = Setup::with_key(&hex(&data["contract"], "publicKey"));
    let published = &data["published"];
    assert_eq!(
        setup.submit(
            text(published, "name"),
            text(published, "version"),
            text(published, "integrity"),
            &hex(&data["contract"], "signature"),
        ),
        Err(Some(Error::InvalidVersion))
    );
}

// Examples shared with the CLI and the web app

#[test]
fn checks_the_shared_claims() {
    let data = claim_examples();
    let key = fake_registry_key();
    assert_eq!(hex(&data, "registryPublicKey"), public_key(&key));

    let setup = Setup::new();
    let submit = |example| {
        let (package, version, integrity) = (
            text(example, "package"),
            text(example, "version"),
            text(example, "integrity"),
        );
        let signature = sign(&key, &format!("{package}@{version}:{integrity}"));
        assert_eq!(hex(example, "signature"), signature, "{package}");
        setup.submit(package, version, integrity, &signature)
    };
    for example in data["claims"].as_array().unwrap() {
        let claim = submit(example).unwrap();
        assert_eq!(claim.sequence, example["sequence"].as_u64().unwrap());
        assert_eq!(
            claim.payout.to_string(),
            setup.string(text(example, "payout"))
        );
    }
    // Their form and signature pass: only the number stops them.
    for example in data["formatOnly"].as_array().unwrap() {
        assert_eq!(submit(example), Err(Some(Error::ClaimOutOfReach)));
    }
}

/// Every refused value comes with a valid signature over it: only the strict
/// reading of the arguments stops these claims.
#[test]
fn refuses_the_shared_malformed_values() {
    let data = claim_examples();
    let setup = Setup::new();
    let good_version = claim_version(1, &author_address(&setup.env, "author"));
    let refuse = |package: &str, version: &str, integrity: &str, error: Error| {
        let message = format!("{package}@{version}:{integrity}");
        let signature = sign(&fake_registry_key(), &message);
        assert_eq!(
            setup.submit(package, version, integrity, &signature),
            Err(Some(error)),
            "{message}"
        );
    };
    for package in texts(&data["refused"], "packages") {
        refuse(package, &good_version, INTEGRITY, Error::InvalidPackage);
    }
    for version in texts(&data["refused"], "versions") {
        refuse(PACKAGE, version, INTEGRITY, Error::InvalidVersion);
    }
    for integrity in texts(&data["refused"], "integrities") {
        refuse(PACKAGE, &good_version, integrity, Error::InvalidIntegrity);
    }
    refuse(
        &"a".repeat(215),
        &good_version,
        INTEGRITY,
        Error::InvalidPackage,
    );
}

#[test]
fn accepts_every_kind_of_package_name() {
    let setup = Setup::new();
    let payer = setup.payer();
    for package in texts(&claim_examples(), "acceptedPackages") {
        setup.fund(&payer, package, 1);
        assert_eq!(setup.waiting(package), 1, "{package}");
    }
    setup.fund(&payer, &"a".repeat(214), 1);
}

/// One signed text, cut at other places: the same bytes must not be read as a
/// claim on another package or for another address.
#[test]
fn a_signed_text_has_a_single_reading() {
    let setup = Setup::new();
    let author = author_address(&setup.env, "author");
    let thief = author_address(&setup.env, "thief");
    let (inner, outer) = (claim_version(1, &thief), claim_version(1, &author));

    let message = format!("victim@{inner}:{INTEGRITY}@{outer}:{INTEGRITY}");
    let signature = sign(&fake_registry_key(), &message);
    for (package, version, integrity, error) in [
        (
            format!("victim@{inner}:{INTEGRITY}"),
            outer.clone(),
            INTEGRITY.to_string(),
            Error::InvalidPackage,
        ),
        (
            "victim".to_string(),
            format!("{inner}:{INTEGRITY}@{outer}"),
            INTEGRITY.to_string(),
            Error::InvalidVersion,
        ),
        (
            "victim".to_string(),
            inner.clone(),
            format!("{INTEGRITY}@{outer}:{INTEGRITY}"),
            Error::InvalidIntegrity,
        ),
    ] {
        assert_eq!(format!("{package}@{version}:{integrity}"), message);
        assert_eq!(
            setup.submit(&package, &version, &integrity, &signature),
            Err(Some(error))
        );
    }
}
