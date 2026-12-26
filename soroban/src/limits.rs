//! Bounds of the durations fixed at deployment, in seconds, and of claim numbers.

const MINUTE: u64 = 60;
pub const DAY: u64 = 24 * 60 * MINUTE;

/// Shortest claim or rotation delay: enough to be observed in a testnet demo.
pub const MIN_DELAY: u64 = MINUTE;
pub const MAX_CLAIM_DELAY: u64 = 30 * DAY;
pub const MAX_ROTATION_DELAY: u64 = 90 * DAY;
pub const MAX_REFUND_PERIOD: u64 = 366 * DAY;

/// How far above the standing claim the next one can be, or above zero for a
/// first claim. Without it, someone who could publish a package only once would
/// take the largest number there is, and nobody could ever replace their claim.
pub const MAX_CLAIM_STEP: u64 = 100;
