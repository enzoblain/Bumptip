//! The contract's functions: who may move the money, and when.

use soroban_sdk::{
    contract, contractimpl, panic_with_error, token::TokenClient, Address, BytesN, Env, String, Vec,
};

use crate::{
    limits, npm, storage, Claim, Claimed, Config, Deposit, Error, Funded, KeyAnnounced, NextKey,
    Payment, Refunded, Released,
};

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
        if !(limits::MIN_DELAY..=limits::MAX_CLAIM_DELAY).contains(&claim_delay)
            || !(claim_delay..=limits::MAX_REFUND_PERIOD).contains(&refund_period)
            || !(limits::MIN_DELAY..=limits::MAX_ROTATION_DELAY).contains(&rotation_delay)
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
    /// A larger `n` replaces the standing claim and restarts the delay. It can
    /// be at most 100 above the standing one, and at most 100 for a first claim.
    ///
    /// Fails with `InvalidPackage`, `InvalidVersion`, `InvalidIntegrity`,
    /// `StaleClaim` or `ClaimOutOfReach`. The host itself stops the call when
    /// the address checksum is wrong or the signature is not valid for the
    /// current npm key.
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
        let standing = storage::claim(&env, &id).map(|claim| claim.sequence);
        if standing.is_some_and(|standing| sequence <= standing) {
            return Err(Error::StaleClaim);
        }
        // Cannot overflow: a sequence that was accepted is below 2^53.
        if sequence > standing.unwrap_or(0) + limits::MAX_CLAIM_STEP {
            return Err(Error::ClaimOutOfReach);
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
