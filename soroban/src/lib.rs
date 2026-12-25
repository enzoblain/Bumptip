//! Bumptip escrow contract.
//!
//! Money waits here under the name of an npm package. The package's author is
//! meant to collect it by publishing a version whose number is a Stellar
//! address, which has not been tried on npm yet (see `docs/npm-spike.md`).
//! Anyone can bring npm's signature over that version, and the money goes to
//! the address after a public delay during which payers can take it back.
//!
//! The interface, its errors, events and storage lifetimes are documented in
//! `docs/contract.md`.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, Address, BytesN, Env, String, Vec,
};

mod npm;
mod storage;

const MINUTE: u64 = 60;
const DAY: u64 = 24 * 60 * MINUTE;

/// Shortest claim or rotation delay: enough to be observed in a testnet demo.
const MIN_DELAY: u64 = MINUTE;
const MAX_CLAIM_DELAY: u64 = 30 * DAY;
const MAX_ROTATION_DELAY: u64 = 90 * DAY;
const MAX_REFUND_PERIOD: u64 = 366 * DAY;

/// Reasons for which the contract refuses a call.
///
/// A failure inside a token comes back with the token's own code. This range
/// is used neither by Stellar asset contracts (under 100) nor by the
/// OpenZeppelin contracts (up to 7007).
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// A delay given at deployment is out of bounds.
    InvalidConfig = 8801,
    /// The registry key is not in the uncompressed SEC1 form.
    InvalidKey = 8802,
    /// The package name is not one npm accepts.
    InvalidPackage = 8803,
    /// The version is not `0.0.0-stellar.<n>.<G address>`.
    InvalidVersion = 8804,
    /// The integrity is not a SHA-512 one.
    InvalidIntegrity = 8805,
    /// `fund` was called without any payment.
    NoPayment = 8806,
    /// A payment is zero or negative.
    InvalidAmount = 8807,
    /// The package already has a claim with this sequence number or a larger one.
    StaleClaim = 8808,
    /// The package has no claim.
    NoClaim = 8809,
    /// The claim's public delay is not over.
    ClaimPending = 8810,
    /// Nothing waits for this package in this token.
    NothingToRelease = 8811,
    /// This payer has nothing waiting for this package in this token.
    NothingToRefund = 8812,
    /// The payer cannot take the money back at this time.
    RefundLocked = 8813,
}

/// Values fixed at deployment. Durations are in seconds.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// The trusted party: the only one who can announce a new npm key.
    pub admin: Address,
    /// Time between a claim and the first possible release.
    pub claim_delay: u64,
    /// Time after which money nobody collected can go back to its payer.
    pub refund_period: u64,
    /// Time between the announcement of an npm key and its use.
    pub rotation_delay: u64,
}

/// An npm key announced to replace the current one.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NextKey {
    /// An uncompressed SEC1 P-256 point.
    pub key: BytesN<65>,
    /// Ledger time from which it replaces the current key.
    pub effective_at: u64,
}

/// One line of a `fund` call.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payment {
    pub package: String,
    /// In the token's smallest unit.
    pub amount: i128,
}

/// A package's latest claim. It stands until a larger sequence replaces it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Claim {
    /// The `n` of `0.0.0-stellar.<n>.<address>`.
    pub sequence: u64,
    /// The address in the signed version, the only one that can be paid.
    pub payout: Address,
    /// Ledger time from which the money can be released.
    pub release_at: u64,
}

/// What one payer has waiting for one package in one token.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deposit {
    pub amount: i128,
    /// Ledger time of the payer's latest payment, which restarts the refund period.
    pub funded_at: u64,
}

/// Money was put aside for a package.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Funded {
    #[topic]
    pub package: String,
    #[topic]
    pub payer: Address,
    pub token: Address,
    pub amount: i128,
}

/// A claim was accepted, for the first time or in place of an older one.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Claimed {
    #[topic]
    pub package: String,
    pub sequence: u64,
    pub payout: Address,
    pub release_at: u64,
}

/// A package's money in one token was sent to its author.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Released {
    #[topic]
    pub package: String,
    pub token: Address,
    pub payout: Address,
    pub amount: i128,
}

/// A payer took their money back.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refunded {
    #[topic]
    pub package: String,
    #[topic]
    pub payer: Address,
    pub token: Address,
    pub amount: i128,
}

/// A new npm key was announced.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct KeyAnnounced {
    pub key: BytesN<65>,
    pub effective_at: u64,
}

#[contract]
pub struct Escrow;

#[contractimpl]
impl Escrow {
    /// Deploys the escrow. Nothing set here can be changed later, except the
    /// npm key, through [`Escrow::announce_key`].
    ///
    /// - `admin`: the trusted party that announces npm key rotations.
    /// - `npm_key`: npm's current P-256 key, as an uncompressed SEC1 point.
    /// - `claim_delay`: seconds, from 1 minute to 30 days.
    /// - `refund_period`: seconds, from `claim_delay` to 366 days.
    /// - `rotation_delay`: seconds, from 1 minute to 90 days.
    ///
    /// Fails with `InvalidConfig` or `InvalidKey`. The host itself stops the
    /// call when the key is not a point of the curve.
    pub fn __constructor(
        env: Env,
        admin: Address,
        npm_key: BytesN<65>,
        claim_delay: u64,
        refund_period: u64,
        rotation_delay: u64,
    ) {
        if !(MIN_DELAY..=MAX_CLAIM_DELAY).contains(&claim_delay)
            || !(claim_delay..=MAX_REFUND_PERIOD).contains(&refund_period)
            || !(MIN_DELAY..=MAX_ROTATION_DELAY).contains(&rotation_delay)
        {
            panic_with_error!(&env, Error::InvalidConfig);
        }
        if let Err(error) = npm::check_key(&env, &npm_key) {
            panic_with_error!(&env, error);
        }
        storage::set_config(
            &env,
            &Config {
                admin,
                claim_delay,
                refund_period,
                rotation_delay,
            },
        );
        storage::set_npm_key(&env, &npm_key);
    }

    /// Puts money aside for one or several packages, in one transfer.
    ///
    /// Needs the authorization of `payer`. Money for a package that already
    /// has a claim follows that claim: it can be released as soon as the
    /// claim's delay is over, at once if it already is.
    ///
    /// Fails with `NoPayment`, `InvalidPackage` or `InvalidAmount`, or if the
    /// token refuses the transfer; no payment is kept in that case.
    pub fn fund(
        env: Env,
        payer: Address,
        token: Address,
        payments: Vec<Payment>,
    ) -> Result<(), Error> {
        payer.require_auth();
        storage::keep_instance_alive(&env);
        if payments.is_empty() {
            return Err(Error::NoPayment);
        }

        let now = env.ledger().timestamp();
        let mut total: i128 = 0;
        for Payment { package, amount } in payments {
            let id = npm::package_id(&env, &package)?;
            if amount <= 0 {
                return Err(Error::InvalidAmount);
            }
            total += amount;
            storage::add_deposit(&env, &id, &token, &payer, amount, now);
            // A package that is paid keeps the claim that decides who gets it.
            storage::keep_claim_alive(&env, &id);
            Funded {
                package,
                payer: payer.clone(),
                token: token.clone(),
                amount,
            }
            .publish(&env);
        }
        TokenClient::new(&env, &token).transfer(&payer, env.current_contract_address(), &total);
        Ok(())
    }

    /// Records the address that `package`'s author published, and starts the
    /// public delay. Anyone can call it: only npm's signature counts.
    ///
    /// - `version`: the published version, `0.0.0-stellar.<n>.<G address>`.
    /// - `integrity`: the version's `dist.integrity`, `sha512-<base64>`.
    /// - `signature`: npm's signature as `r || s`. Soroban only accepts the
    ///   low-S form, which npm does not guarantee: normalize `s` first.
    ///
    /// A larger `n` replaces the standing claim and restarts the delay.
    ///
    /// Fails with `InvalidPackage`, `InvalidVersion`, `InvalidIntegrity` or
    /// `StaleClaim`. The host itself stops the call when the address checksum
    /// is wrong or the signature is not valid for the current npm key.
    pub fn claim(
        env: Env,
        package: String,
        version: String,
        integrity: String,
        signature: BytesN<64>,
    ) -> Result<Claim, Error> {
        storage::keep_instance_alive(&env);
        let id = npm::package_id(&env, &package)?;
        let (sequence, payout) = npm::parse_claim_version(&env, &version)?;
        npm::verify_signature(&env, &package, &version, &integrity, &signature)?;
        if storage::claim(&env, &id).is_some_and(|standing| sequence <= standing.sequence) {
            return Err(Error::StaleClaim);
        }

        let claim = Claim {
            sequence,
            payout,
            release_at: env.ledger().timestamp() + storage::config(&env).claim_delay,
        };
        storage::set_claim(&env, &id, &claim);
        Claimed {
            package,
            sequence,
            payout: claim.payout.clone(),
            release_at: claim.release_at,
        }
        .publish(&env);
        Ok(claim)
    }

    /// Sends everything that waits for `package` in `token` to the claimed
    /// address, once the delay is over. Anyone can call it.
    ///
    /// Returns the amount sent. Fails with `InvalidPackage`, `NoClaim`,
    /// `ClaimPending` or `NothingToRelease`. If the address cannot receive the
    /// token, the transfer fails and the money stays: retry later, claim with
    /// another address, or let payers take it back after the refund period.
    pub fn release(env: Env, package: String, token: Address) -> Result<i128, Error> {
        storage::keep_instance_alive(&env);
        let id = npm::package_id(&env, &package)?;
        let claim = storage::claim(&env, &id).ok_or(Error::NoClaim)?;
        if env.ledger().timestamp() < claim.release_at {
            return Err(Error::ClaimPending);
        }
        let amount = storage::empty_pot(&env, &id, &token);
        if amount == 0 {
            return Err(Error::NothingToRelease);
        }
        storage::keep_claim_alive(&env, &id);
        Released {
            package,
            token: token.clone(),
            payout: claim.payout.clone(),
            amount,
        }
        .publish(&env);
        TokenClient::new(&env, &token).transfer(
            &env.current_contract_address(),
            &claim.payout,
            &amount,
        );
        Ok(amount)
    }

    /// Gives `payer` back everything they have waiting for `package` in
    /// `token`. Needs their authorization.
    ///
    /// Possible while a claim's delay runs, and once the refund period has
    /// passed since their latest payment and since the end of the claim's
    /// delay, if there is a claim.
    ///
    /// Returns the amount sent. Fails with `InvalidPackage`,
    /// `NothingToRefund` or `RefundLocked`.
    pub fn refund(
        env: Env,
        payer: Address,
        package: String,
        token: Address,
    ) -> Result<i128, Error> {
        payer.require_auth();
        storage::keep_instance_alive(&env);
        let id = npm::package_id(&env, &package)?;
        let deposit = storage::deposit(&env, &id, &token, &payer).ok_or(Error::NothingToRefund)?;

        let now = env.ledger().timestamp();
        let release_at = storage::claim(&env, &id).map_or(0, |claim| claim.release_at);
        let unclaimed_at = deposit.funded_at.max(release_at) + storage::config(&env).refund_period;
        if now >= release_at && now < unclaimed_at {
            return Err(Error::RefundLocked);
        }

        storage::remove_deposit(&env, &id, &token, &payer, deposit.amount);
        Refunded {
            package,
            payer: payer.clone(),
            token: token.clone(),
            amount: deposit.amount,
        }
        .publish(&env);
        TokenClient::new(&env, &token).transfer(
            &env.current_contract_address(),
            &payer,
            &deposit.amount,
        );
        Ok(deposit.amount)
    }

    /// Announces the npm key that replaces the current one after the rotation
    /// delay. Needs the admin's authorization.
    ///
    /// A new announcement replaces one that is not effective yet; announcing
    /// the current key again cancels it. Standing claims are not affected.
    ///
    /// Returns the time the key takes effect. Fails with `InvalidKey`. The host
    /// itself stops the call when the key is not a point of the curve.
    pub fn announce_key(env: Env, key: BytesN<65>) -> Result<u64, Error> {
        let config = storage::config(&env);
        config.admin.require_auth();
        storage::keep_instance_alive(&env);
        npm::check_key(&env, &key)?;

        let effective_at = env.ledger().timestamp() + config.rotation_delay;
        // An earlier announcement may already be in effect: keep its key.
        storage::set_npm_key(&env, &storage::npm_key(&env));
        storage::set_next_key(
            &env,
            &NextKey {
                key: key.clone(),
                effective_at,
            },
        );
        KeyAnnounced { key, effective_at }.publish(&env);
        Ok(effective_at)
    }

    /// Returns the values fixed at deployment.
    pub fn config(env: Env) -> Config {
        storage::config(&env)
    }

    /// Returns the npm key claims are checked against now.
    pub fn npm_key(env: Env) -> BytesN<65> {
        storage::npm_key(&env)
    }

    /// Returns the announced npm key, or nothing once it is the current one.
    pub fn next_npm_key(env: Env) -> Option<NextKey> {
        storage::next_key(&env)
    }

    /// Returns the package's standing claim, released or not. Fails with
    /// `InvalidPackage`.
    pub fn get_claim(env: Env, package: String) -> Result<Option<Claim>, Error> {
        Ok(storage::claim(&env, &npm::package_id(&env, &package)?))
    }

    /// Returns what waits for the package in `token`, from all payers. Fails
    /// with `InvalidPackage`.
    pub fn balance(env: Env, package: String, token: Address) -> Result<i128, Error> {
        let id = npm::package_id(&env, &package)?;
        Ok(storage::pot(&env, &id, &token).amount)
    }

    /// Returns what `payer` has waiting for the package in `token`, or nothing
    /// if it was released or refunded. Fails with `InvalidPackage`.
    pub fn get_deposit(
        env: Env,
        payer: Address,
        package: String,
        token: Address,
    ) -> Result<Option<Deposit>, Error> {
        let id = npm::package_id(&env, &package)?;
        Ok(storage::deposit(&env, &id, &token, &payer))
    }
}

#[cfg(test)]
mod test;
