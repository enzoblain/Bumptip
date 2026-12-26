//! Bounds of the durations fixed at deployment, in seconds.

const MINUTE: u64 = 60;
pub const DAY: u64 = 24 * 60 * MINUTE;

/// Shortest claim or rotation delay: enough to be observed in a testnet demo.
pub const MIN_DELAY: u64 = MINUTE;
pub const MAX_CLAIM_DELAY: u64 = 30 * DAY;
pub const MAX_ROTATION_DELAY: u64 = 90 * DAY;
pub const MAX_REFUND_PERIOD: u64 = 366 * DAY;
