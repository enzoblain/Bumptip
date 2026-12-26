//! A deployed escrow with its actors, and the data the tests share.

use p256::ecdsa::{signature::Signer, Signature, SigningKey};
use serde_json::Value;
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _, StellarAssetContract},
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{
        AccountEntry, AccountEntryExt, AccountId, LedgerEntry, LedgerEntryData, LedgerEntryExt,
        LedgerKey, LedgerKeyAccount, PublicKey, ScAddress, SequenceNumber, Thresholds, Uint256,
        VecM,
    },
    Address, Bytes, BytesN, Env, Event, String, TryFromVal,
};
use std::{format, rc::Rc, vec::Vec as StdVec};

use crate::{limits::DAY, Claim, Error, Escrow, EscrowClient, Payment};

pub const CLAIM_DELAY: u64 = 7 * DAY;
pub const REFUND_PERIOD: u64 = 180 * DAY;
pub const ROTATION_DELAY: u64 = 14 * DAY;
pub const START: u64 = 1_800_000_000;
pub const SECONDS_PER_LEDGER: u64 = 5;
/// Testnet's and mainnet's limit, about 180 days.
pub const MAX_ENTRY_TTL: u32 = 3_110_400;

pub const PACKAGE: &str = "bumptip-example";
pub const INTEGRITY: &str = "sha512-qCqy1xSoaugxOD4IVHb1ZWdkvCF2W3aE2okKouWj8VwJ+ztskSiXoBnCSJqfKT+cVPJhuJqe9YLbY425+Zh00g==";

pub struct Setup {
    pub env: Env,
    pub escrow: EscrowClient<'static>,
    pub admin: Address,
    pub token: Address,
}

impl Setup {
    pub fn new() -> Self {
        Self::with_key(&public_key(&fake_registry_key()))
    }

    pub fn with_key(npm_key: &[u8; 65]) -> Self {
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

    pub fn string(&self, text: &str) -> String {
        String::from_str(&self.env, text)
    }

    /// A payer holding 1000 units of the token.
    pub fn payer(&self) -> Address {
        let payer = Address::generate(&self.env);
        self.mint(&self.token, &payer);
        payer
    }

    pub fn mint(&self, token: &Address, to: &Address) {
        StellarAssetClient::new(&self.env, token).mint(to, &1000);
    }

    /// An existing account that can receive the token.
    pub fn author(&self, name: &str) -> Address {
        let author = self.account(name);
        StellarAssetClient::new(&self.env, &self.token).trust(&author);
        author
    }

    /// An existing account without any trustline.
    pub fn account(&self, name: &str) -> Address {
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

    pub fn fund(&self, payer: &Address, package: &str, amount: i128) {
        self.escrow.fund(
            payer,
            &self.token,
            &vec![&self.env, self.payment(package, amount)],
        );
    }

    pub fn payment(&self, package: &str, amount: i128) -> Payment {
        Payment {
            package: self.string(package),
            amount,
        }
    }

    /// Claims with a signature by the fake registry over exactly these values.
    pub fn claim(&self, package: &str, sequence: u64, payout: &Address) -> Result<Claim, Error> {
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
    pub fn submit(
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

    pub fn release(&self, package: &str) -> Result<i128, Option<Error>> {
        self.escrow
            .try_release(&self.string(package), &self.token)
            .map(Result::unwrap)
            .map_err(Result::ok)
    }

    pub fn refund(&self, payer: &Address, package: &str) -> Result<i128, Option<Error>> {
        self.escrow
            .try_refund(payer, &self.string(package), &self.token)
            .map(Result::unwrap)
            .map_err(Result::ok)
    }

    pub fn waiting(&self, package: &str) -> i128 {
        self.escrow.balance(&self.string(package), &self.token)
    }

    pub fn held(&self, owner: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(owner)
    }

    /// Moves the clock and the ledger number together, as a network does.
    pub fn wait(&self, seconds: u64) {
        self.env.ledger().with_mut(|ledger| {
            ledger.timestamp += seconds;
            ledger.sequence_number += (seconds / SECONDS_PER_LEDGER) as u32;
        });
    }

    pub fn assert_last_event(&self, event: impl Event) {
        let events = self.env.events().all();
        let ours = events.filter_by_contract(&self.escrow.address);
        assert_eq!(
            ours.events().last().unwrap(),
            &event.to_xdr(&self.env, &self.escrow.address)
        );
    }
}

pub fn new_token(env: &Env) -> StellarAssetContract {
    env.register_stellar_asset_contract_v2(Address::generate(env))
}

/// TEST DATA: anyone can derive these keys. They stand for npm's key, and for
/// keys that are not npm's.
pub fn fake_key(label: &str) -> SigningKey {
    SigningKey::from_slice(&sha256(label)).unwrap()
}

pub fn fake_registry_key() -> SigningKey {
    fake_key("bumptip fake npm registry key")
}

pub fn sha256(text: &str) -> [u8; 32] {
    let env = Env::default();
    env.crypto()
        .sha256(&Bytes::from_slice(&env, text.as_bytes()))
        .to_array()
}

pub fn public_key(key: &SigningKey) -> [u8; 65] {
    key.verifying_key()
        .to_encoded_point(false)
        .as_bytes()
        .try_into()
        .unwrap()
}

/// Signs as npm does, in the low-S form the contract takes.
pub fn sign(key: &SigningKey, message: &str) -> [u8; 64] {
    let signature: Signature = key.sign(message.as_bytes());
    let signature = signature.normalize_s().unwrap_or(signature);
    signature.to_bytes().into()
}

pub fn high_s(signature: &[u8; 64]) -> [u8; 64] {
    let (r, s) = Signature::from_slice(signature).unwrap().split_scalars();
    Signature::from_scalars(r, -s).unwrap().to_bytes().into()
}

/// An account nobody holds the key of.
pub fn author_address(env: &Env, name: &str) -> Address {
    let key = PublicKey::PublicKeyTypeEd25519(Uint256(sha256(name)));
    Address::try_from_val(env, &ScAddress::Account(AccountId(key))).unwrap()
}

pub fn claim_version(sequence: u64, payout: &Address) -> std::string::String {
    format!("0.0.0-stellar.{sequence}.{}", payout.to_string())
}

pub fn shared(file: &str) -> Value {
    serde_json::from_str(file).unwrap()
}

/// Real registry data for express@5.3.0.
pub fn express() -> Value {
    shared(include_str!("../../../contracts/npm-signature.json"))
}

/// Claims signed by the fake registry, and values both sides must refuse.
pub fn claim_examples() -> Value {
    shared(include_str!("../../../contracts/claims.json"))
}

pub fn text<'a>(data: &'a Value, field: &str) -> &'a str {
    data[field].as_str().unwrap()
}

pub fn texts<'a>(data: &'a Value, field: &str) -> StdVec<&'a str> {
    let list = data[field].as_array().unwrap();
    list.iter().map(|item| item.as_str().unwrap()).collect()
}

pub fn hex<const N: usize>(data: &Value, field: &str) -> [u8; N] {
    let hex = text(data, field);
    let bytes: StdVec<u8> = (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
        .collect();
    bytes.try_into().unwrap()
}
