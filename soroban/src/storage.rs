//! Storage layout and lifetimes.
//!
//! Every entry is persistent: when its lifetime ends, the network archives it
//! and a transaction can restore it, but never reads it as missing. Neither
//! money nor the last claim sequence can be lost that way.

use soroban_sdk::{contracttype, Address, BytesN, Env};

use crate::{Claim, Config, Deposit, NextKey};

/// About a day: entries are not extended again for less than that.
const TTL_SLACK: u32 = 17_280;

#[contracttype]
pub enum DataKey {
    Config,
    NpmKey,
    NextKey,
    /// Package hash.
    Claim(BytesN<32>),
    /// Package hash, token.
    Pot(BytesN<32>, Address),
    /// Package hash, token, payer.
    Deposit(BytesN<32>, Address, Address),
}

/// All the money waiting for a package in one token.
#[contracttype]
pub struct Pot {
    pub amount: i128,
    /// Number of releases so far. A deposit made in an earlier round was paid
    /// out, so a release settles every deposit without touching them.
    round: u32,
}

#[contracttype]
struct StoredDeposit {
    deposit: Deposit,
    round: u32,
}

/// Returns the values fixed at deployment. Never missing: the constructor stores them.
pub fn config(env: &Env) -> Config {
    env.storage().instance().get(&DataKey::Config).unwrap()
}

/// Stores the configuration. Only for the constructor: payers rely on delays that never change.
pub fn set_config(env: &Env, config: &Config) {
    env.storage().instance().set(&DataKey::Config, config);
}

/// Returns the npm key in use: the announced one once its time has come.
pub fn npm_key(env: &Env) -> BytesN<65> {
    let instance = env.storage().instance();
    match instance.get::<_, NextKey>(&DataKey::NextKey) {
        Some(next) if is_effective(env, &next) => next.key,
        _ => instance.get(&DataKey::NpmKey).unwrap(),
    }
}

/// Stores the key in use while no announced key is effective. The caller checks
/// the key, and that the admin asked for it.
pub fn set_npm_key(env: &Env, key: &BytesN<65>) {
    env.storage().instance().set(&DataKey::NpmKey, key);
}

/// Returns the announced npm key, unless it is already in use.
pub fn next_key(env: &Env) -> Option<NextKey> {
    let next = env.storage().instance().get(&DataKey::NextKey)?;
    (!is_effective(env, &next)).then_some(next)
}

/// Stores an announced key in place of any earlier one: put that one in use
/// first if its time has come. The caller checks the key and the admin.
pub fn set_next_key(env: &Env, next: &NextKey) {
    env.storage().instance().set(&DataKey::NextKey, next);
}

fn is_effective(env: &Env, next: &NextKey) -> bool {
    env.ledger().timestamp() >= next.effective_at
}

/// Returns the claim that stands for a package, whether or not its delay is over.
pub fn claim(env: &Env, package: &BytesN<32>) -> Option<Claim> {
    env.storage()
        .persistent()
        .get(&DataKey::Claim(package.clone()))
}

/// Replaces the standing claim. The caller checks npm's signature and that the
/// sequence is larger: an older claim could be replayed otherwise.
pub fn set_claim(env: &Env, package: &BytesN<32>, claim: &Claim) {
    let key = DataKey::Claim(package.clone());
    env.storage().persistent().set(&key, claim);
    keep_alive(env, &key);
}

/// Returns the money waiting for a package, in the smallest unit of the token.
/// A pot that was never paid is empty, in its first round.
pub fn pot(env: &Env, package: &BytesN<32>, token: &Address) -> Pot {
    env.storage()
        .persistent()
        .get(&DataKey::Pot(package.clone(), token.clone()))
        .unwrap_or(Pot {
            amount: 0,
            round: 0,
        })
}

/// Takes everything out of a pot and settles its deposits. Returns the amount.
pub fn empty_pot(env: &Env, package: &BytesN<32>, token: &Address) -> i128 {
    let Pot { amount, round } = pot(env, package, token);
    if amount > 0 {
        let emptied = Pot {
            amount: 0,
            round: round + 1,
        };
        set_pot(env, package, token, &emptied);
    }
    amount
}

/// Returns what a payer still has in the pot.
pub fn deposit(
    env: &Env,
    package: &BytesN<32>,
    token: &Address,
    payer: &Address,
) -> Option<Deposit> {
    let key = DataKey::Deposit(package.clone(), token.clone(), payer.clone());
    let stored: StoredDeposit = env.storage().persistent().get(&key)?;
    (stored.round == pot(env, package, token).round).then_some(stored.deposit)
}

/// Adds `amount`, in the smallest unit of the token, to a payer's deposit and
/// to the pot. The caller checks that it is positive and transfers it.
///
/// `now` dates the whole deposit, earlier payments included: the refund period
/// starts again.
pub fn add_deposit(
    env: &Env,
    package: &BytesN<32>,
    token: &Address,
    payer: &Address,
    amount: i128,
    now: u64,
) {
    let earlier = deposit(env, package, token, payer).map_or(0, |deposit| deposit.amount);
    let mut pot = pot(env, package, token);
    pot.amount += amount;
    set_pot(env, package, token, &pot);

    let key = DataKey::Deposit(package.clone(), token.clone(), payer.clone());
    let stored = StoredDeposit {
        deposit: Deposit {
            amount: earlier + amount,
            funded_at: now,
        },
        round: pot.round,
    };
    env.storage().persistent().set(&key, &stored);
    keep_alive(env, &key);
}

/// Forgets a payer's deposit and takes its `amount` out of the pot.
pub fn remove_deposit(
    env: &Env,
    package: &BytesN<32>,
    token: &Address,
    payer: &Address,
    amount: i128,
) {
    let key = DataKey::Deposit(package.clone(), token.clone(), payer.clone());
    env.storage().persistent().remove(&key);
    let mut pot = pot(env, package, token);
    pot.amount -= amount;
    set_pot(env, package, token, &pot);
}

/// Extends the contract's own lifetime, configuration and code included.
pub fn keep_instance_alive(env: &Env) {
    let ttl = env.storage().max_ttl();
    env.storage().instance().extend_ttl(ttl - TTL_SLACK, ttl);
}

/// Extends the claim, if there is one, when money moves for its package: a
/// claim that is only read is not extended.
pub fn keep_claim_alive(env: &Env, package: &BytesN<32>) {
    let key = DataKey::Claim(package.clone());
    if env.storage().persistent().has(&key) {
        keep_alive(env, &key);
    }
}

/// A pot is never removed, even empty: its round tells which deposits are settled.
fn set_pot(env: &Env, package: &BytesN<32>, token: &Address, pot: &Pot) {
    let key = DataKey::Pot(package.clone(), token.clone());
    env.storage().persistent().set(&key, pot);
    keep_alive(env, &key);
}

/// Extends an entry to the longest lifetime the network allows.
fn keep_alive(env: &Env, key: &DataKey) {
    let ttl = env.storage().max_ttl();
    env.storage()
        .persistent()
        .extend_ttl(key, ttl - TTL_SLACK, ttl);
}
