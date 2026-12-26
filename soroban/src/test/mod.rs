//! Claims are tested with a fake registry key, since npm has not signed a
//! claim version yet. npm's own key and signature come from a real package.

mod claim_numbers;
mod claims;
mod deployment;
mod funding;
mod key_rotation;
mod lifetimes;
mod refunds;
mod setup;
mod signatures;
