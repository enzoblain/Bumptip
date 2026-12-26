//! What callers of the contract see besides its functions: errors, values and
//! events.

use soroban_sdk::{contracterror, contractevent, contracttype, Address, BytesN, String};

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
    /// The sequence number is more than 100 above the standing claim's, or
    /// above 100 for a first claim.
    ClaimOutOfReach = 8814,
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

/// A package's latest claim. It stands until a larger sequence, by at most
/// 100, replaces it.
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
