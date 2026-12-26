//! Claims are tested with a fake registry key, since npm has not signed a
//! claim version yet. npm's own key and signature come from a real package.

extern crate std;

use p256::ecdsa::{signature::Signer, Signature, SigningKey};
use serde_json::Value;
use soroban_sdk::{
    testutils::{
        storage::{Instance as _, Persistent as _},
        Address as _, Events as _, Ledger as _, StellarAssetContract,
    },
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{
        AccountEntry, AccountEntryExt, AccountId, LedgerEntry, LedgerEntryData, LedgerEntryExt,
        LedgerKey, LedgerKeyAccount, PublicKey, ScAddress, SequenceNumber, Thresholds, Uint256,
        VecM,
    },
    Address, Bytes, BytesN, Env, Event, String, TryFromVal,
};
use std::{format, rc::Rc, string::ToString, vec::Vec as StdVec};

use crate::{
    limits::DAY, npm, storage::DataKey, Claim, Claimed, Config, Error, Escrow, EscrowClient,
    Funded, KeyAnnounced, NextKey, Payment, Refunded, Released,
};

const CLAIM_DELAY: u64 = 7 * DAY;
const REFUND_PERIOD: u64 = 180 * DAY;
const ROTATION_DELAY: u64 = 14 * DAY;
const START: u64 = 1_800_000_000;
const SECONDS_PER_LEDGER: u64 = 5;
/// Testnet's and mainnet's limit, about 180 days.
const MAX_ENTRY_TTL: u32 = 3_110_400;

const PACKAGE: &str = "bumptip-example";
const INTEGRITY: &str = "sha512-qCqy1xSoaugxOD4IVHb1ZWdkvCF2W3aE2okKouWj8VwJ+ztskSiXoBnCSJqfKT+cVPJhuJqe9YLbY425+Zh00g==";

struct Setup {
    env: Env,
    escrow: EscrowClient<'static>,
    admin: Address,
    token: Address,
}

impl Setup {
    fn new() -> Self {
        Self::with_key(&public_key(&fake_registry_key()))
    }

    fn with_key(npm_key: &[u8; 65]) -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(START);
        env.ledger().set_max_entry_ttl(MAX_ENTRY_TTL);
        let admin = Address::generate(&env);
        let id = env.register(
            Escrow,
            (
                &admin,
                BytesN::from_array(&env, npm_key),
                CLAIM_DELAY,
                REFUND_PERIOD,
                ROTATION_DELAY,
            ),
        );
        let escrow = EscrowClient::new(&env, &id);
        let token = new_token(&env).address();
        Self {
            env,
            escrow,
            admin,
            token,
        }
    }

    fn string(&self, text: &str) -> String {
        String::from_str(&self.env, text)
    }

    /// A payer holding 1000 units of the token.
    fn payer(&self) -> Address {
        let payer = Address::generate(&self.env);
        self.mint(&self.token, &payer);
        payer
    }

    fn mint(&self, token: &Address, to: &Address) {
        StellarAssetClient::new(&self.env, token).mint(to, &1000);
    }

    /// An existing account that can receive the token.
    fn author(&self, name: &str) -> Address {
        let author = self.account(name);
        StellarAssetClient::new(&self.env, &self.token).trust(&author);
        author
    }

    /// An existing account without any trustline.
    fn account(&self, name: &str) -> Address {
        let address = author_address(&self.env, name);
        let ScAddress::Account(account_id) = ScAddress::from(&address) else {
            unreachable!()
        };
        let key = LedgerKey::Account(LedgerKeyAccount {
            account_id: account_id.clone(),
        });
        let entry = LedgerEntry {
            last_modified_ledger_seq: 0,
            data: LedgerEntryData::Account(AccountEntry {
                account_id,
                balance: 100_000_000,
                seq_num: SequenceNumber(0),
                num_sub_entries: 0,
                inflation_dest: None,
                flags: 0,
                home_domain: Default::default(),
                thresholds: Thresholds([1; 4]),
                signers: VecM::default(),
                ext: AccountEntryExt::V0,
            }),
            ext: LedgerEntryExt::V0,
        };
        self.env
            .host()
            .add_ledger_entry(&Rc::new(key), &Rc::new(entry), None)
            .unwrap();
        address
    }

    fn fund(&self, payer: &Address, package: &str, amount: i128) {
        self.escrow.fund(
            payer,
            &self.token,
            &vec![&self.env, self.payment(package, amount)],
        );
    }

    fn payment(&self, package: &str, amount: i128) -> Payment {
        Payment {
            package: self.string(package),
            amount,
        }
    }

    /// Claims with a signature by the fake registry over exactly these values.
    fn claim(&self, package: &str, sequence: u64, payout: &Address) -> Result<Claim, Error> {
        let version = claim_version(sequence, payout);
        let signature = sign(
            &fake_registry_key(),
            &format!("{package}@{version}:{INTEGRITY}"),
        );
        self.submit(package, &version, INTEGRITY, &signature)
            .map_err(|error| error.expect("the host stopped the claim"))
    }

    /// Calls `claim` with raw values. The error is `None` when the host itself
    /// stops the call.
    fn submit(
        &self,
        package: &str,
        version: &str,
        integrity: &str,
        signature: &[u8; 64],
    ) -> Result<Claim, Option<Error>> {
        self.escrow
            .try_claim(
                &self.string(package),
                &self.string(version),
                &self.string(integrity),
                &BytesN::from_array(&self.env, signature),
            )
            .map(Result::unwrap)
            .map_err(Result::ok)
    }

    fn release(&self, package: &str) -> Result<i128, Option<Error>> {
        self.escrow
            .try_release(&self.string(package), &self.token)
            .map(Result::unwrap)
            .map_err(Result::ok)
    }

    fn refund(&self, payer: &Address, package: &str) -> Result<i128, Option<Error>> {
        self.escrow
            .try_refund(payer, &self.string(package), &self.token)
            .map(Result::unwrap)
            .map_err(Result::ok)
    }

    fn waiting(&self, package: &str) -> i128 {
        self.escrow.balance(&self.string(package), &self.token)
    }

    fn held(&self, owner: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(owner)
    }

    /// Moves the clock and the ledger number together, as a network does.
    fn wait(&self, seconds: u64) {
        self.env.ledger().with_mut(|ledger| {
            ledger.timestamp += seconds;
            ledger.sequence_number += (seconds / SECONDS_PER_LEDGER) as u32;
        });
    }

    fn assert_last_event(&self, event: impl Event) {
        let events = self.env.events().all();
        let ours = events.filter_by_contract(&self.escrow.address);
        assert_eq!(
            ours.events().last().unwrap(),
            &event.to_xdr(&self.env, &self.escrow.address)
        );
    }
}

fn new_token(env: &Env) -> StellarAssetContract {
    env.register_stellar_asset_contract_v2(Address::generate(env))
}

/// TEST DATA: anyone can derive these keys. They stand for npm's key, and for
/// keys that are not npm's.
fn fake_key(label: &str) -> SigningKey {
    SigningKey::from_slice(&sha256(label)).unwrap()
}

fn fake_registry_key() -> SigningKey {
    fake_key("bumptip fake npm registry key")
}

fn sha256(text: &str) -> [u8; 32] {
    let env = Env::default();
    env.crypto()
        .sha256(&Bytes::from_slice(&env, text.as_bytes()))
        .to_array()
}

fn public_key(key: &SigningKey) -> [u8; 65] {
    key.verifying_key()
        .to_encoded_point(false)
        .as_bytes()
        .try_into()
        .unwrap()
}

/// Signs as npm does, in the low-S form the contract takes.
fn sign(key: &SigningKey, message: &str) -> [u8; 64] {
    let signature: Signature = key.sign(message.as_bytes());
    let signature = signature.normalize_s().unwrap_or(signature);
    signature.to_bytes().into()
}

fn high_s(signature: &[u8; 64]) -> [u8; 64] {
    let (r, s) = Signature::from_slice(signature).unwrap().split_scalars();
    Signature::from_scalars(r, -s).unwrap().to_bytes().into()
}

/// An account nobody holds the key of.
fn author_address(env: &Env, name: &str) -> Address {
    let key = PublicKey::PublicKeyTypeEd25519(Uint256(sha256(name)));
    Address::try_from_val(env, &ScAddress::Account(AccountId(key))).unwrap()
}

fn claim_version(sequence: u64, payout: &Address) -> std::string::String {
    format!("0.0.0-stellar.{sequence}.{}", payout.to_string())
}

fn shared(file: &str) -> Value {
    serde_json::from_str(file).unwrap()
}

/// Real registry data for express@5.3.0.
fn express() -> Value {
    shared(include_str!("../../contracts/npm-signature.json"))
}

/// Claims signed by the fake registry, and values both sides must refuse.
fn claim_examples() -> Value {
    shared(include_str!("../../contracts/claims.json"))
}

fn text<'a>(data: &'a Value, field: &str) -> &'a str {
    data[field].as_str().unwrap()
}

fn texts<'a>(data: &'a Value, field: &str) -> StdVec<&'a str> {
    let list = data[field].as_array().unwrap();
    list.iter().map(|item| item.as_str().unwrap()).collect()
}

fn hex<const N: usize>(data: &Value, field: &str) -> [u8; N] {
    let hex = text(data, field);
    let bytes: StdVec<u8> = (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
        .collect();
    bytes.try_into().unwrap()
}

// npm's real signature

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

// Shared examples

#[test]
fn accepts_the_shared_claims() {
    let data = claim_examples();
    let key = fake_registry_key();
    assert_eq!(hex(&data, "registryPublicKey"), public_key(&key));

    let setup = Setup::new();
    for example in data["claims"].as_array().unwrap() {
        let (package, version, integrity) = (
            text(example, "package"),
            text(example, "version"),
            text(example, "integrity"),
        );
        let signature = sign(&key, &format!("{package}@{version}:{integrity}"));
        assert_eq!(hex(example, "signature"), signature, "{package}");

        let claim = setup
            .submit(package, version, integrity, &signature)
            .unwrap();
        assert_eq!(claim.sequence, example["sequence"].as_u64().unwrap());
        assert_eq!(
            claim.payout.to_string(),
            setup.string(text(example, "payout"))
        );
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

// Claims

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

// Funding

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

// Refunds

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

// Storage lifetimes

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
fn a_release_extends_the_claim() {
    let setup = Setup::new();
    let author = setup.author("author");
    setup.fund(&setup.payer(), PACKAGE, 10);
    setup.claim(PACKAGE, 1, &author).unwrap();
    setup.wait(CLAIM_DELAY);
    setup.release(PACKAGE).unwrap();

    let env = &setup.env;
    env.as_contract(&setup.escrow.address, || {
        let claim = DataKey::Claim(npm::package_id(env, &setup.string(PACKAGE)).unwrap());
        assert_eq!(
            env.storage().persistent().get_ttl(&claim),
            env.storage().max_ttl()
        );
    });
}

// npm key rotation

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

// Deployment

/// Half of the keys need the other form of the signature `check_key` writes.
#[test]
fn accepts_any_key_on_the_curve() {
    let setup = Setup::with_key(&hex(&express()["contract"], "publicKey"));
    for label in ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"] {
        let key = BytesN::from_array(&setup.env, &public_key(&fake_key(label)));
        setup.escrow.announce_key(&key);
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
