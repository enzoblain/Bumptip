//! What the contract knows about npm: names, claim versions and signatures.

use soroban_sdk::{Address, Bytes, BytesN, Env, String};

use crate::{storage, Error};

const MAX_NAME_LEN: usize = 214;
const VERSION_PREFIX: &[u8] = b"0.0.0-stellar.";
const ADDRESS_LEN: usize = 56;
/// npm compares numeric version parts as JavaScript numbers.
const MAX_SEQUENCE: u64 = (1 << 53) - 1;
const MAX_SEQUENCE_DIGITS: usize = 16;
const MAX_VERSION_LEN: usize = VERSION_PREFIX.len() + MAX_SEQUENCE_DIGITS + 1 + ADDRESS_LEN;
const INTEGRITY_PREFIX: &[u8] = b"sha512-";
/// The prefix, then 64 bytes in base64.
const INTEGRITY_LEN: usize = INTEGRITY_PREFIX.len() + 88;

/// Refuses a key that is not an uncompressed SEC1 point. The host checks that
/// the point is on the curve when the key is used.
pub fn check_key(key: &BytesN<65>) -> Result<(), Error> {
    if key.get_unchecked(0) == 4 {
        Ok(())
    } else {
        Err(Error::InvalidKey)
    }
}

/// Checks a package name and returns the hash it is stored under: a name can
/// be too long for a storage key.
pub fn package_id(env: &Env, name: &String) -> Result<BytesN<32>, Error> {
    let mut buffer = [0; MAX_NAME_LEN];
    let bytes = read(name, &mut buffer).ok_or(Error::InvalidPackage)?;
    if !is_package_name(bytes) {
        return Err(Error::InvalidPackage);
    }
    Ok(env.crypto().sha256(&name.to_bytes()).to_bytes())
}

/// Reads the sequence number and the address of a claim version.
///
/// Traps if the address has a wrong checksum.
pub fn parse_claim_version(env: &Env, version: &String) -> Result<(u64, Address), Error> {
    let mut buffer = [0; MAX_VERSION_LEN];
    let (sequence, address) = read(version, &mut buffer)
        .and_then(split_claim_version)
        .ok_or(Error::InvalidVersion)?;
    let address = Address::from_string_bytes(&Bytes::from_slice(env, address));
    Ok((sequence, address))
}

/// Traps unless the npm key in use signed this version of this package.
///
/// The signed text is rebuilt here as `<name>@<version>:<integrity>`. The
/// caller has checked the name and the version, the integrity is checked here:
/// none can hold the separator that follows it, so one text has one reading.
pub fn verify_signature(
    env: &Env,
    name: &String,
    version: &String,
    integrity: &String,
    signature: &BytesN<64>,
) -> Result<(), Error> {
    let mut buffer = [0; INTEGRITY_LEN];
    if !read(integrity, &mut buffer).is_some_and(is_integrity) {
        return Err(Error::InvalidIntegrity);
    }

    let mut message = name.to_bytes();
    message.push_back(b'@');
    message.append(&version.to_bytes());
    message.push_back(b':');
    message.append(&integrity.to_bytes());
    let digest = env.crypto().sha256(&message);
    env.crypto()
        .secp256r1_verify(&storage::npm_key(env), &digest, signature);
    Ok(())
}

/// Copies a string into `buffer`; returns nothing if it does not fit.
fn read<'a>(string: &String, buffer: &'a mut [u8]) -> Option<&'a [u8]> {
    let bytes = buffer.get_mut(..string.len() as usize)?;
    string.copy_into_slice(bytes);
    Some(bytes)
}

/// `name` or `@scope/name`. Accepts the capitals and punctuation that npm only
/// allows in old names, since those packages can be paid too.
fn is_package_name(name: &[u8]) -> bool {
    let Some(scoped) = name.strip_prefix(b"@") else {
        return is_name_part(name);
    };
    let mut parts = scoped.splitn(2, |&byte| byte == b'/');
    parts.next().is_some_and(is_name_part) && parts.next().is_some_and(is_name_part)
}

fn is_name_part(part: &[u8]) -> bool {
    !part.is_empty()
        && !matches!(part[0], b'.' | b'_')
        && part
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(byte))
}

fn split_claim_version(version: &[u8]) -> Option<(u64, &[u8])> {
    let rest = version.strip_prefix(VERSION_PREFIX)?;
    let (sequence, address) = rest.split_at_checked(rest.len().checked_sub(ADDRESS_LEN)?)?;
    let is_account = address[0] == b'G'
        && address
            .iter()
            .all(|byte| matches!(byte, b'A'..=b'Z' | b'2'..=b'7'));
    if !is_account {
        return None;
    }
    Some((parse_sequence(sequence.strip_suffix(b".")?)?, address))
}

/// Reads a semver number: digits only, without leading zeros.
fn parse_sequence(digits: &[u8]) -> Option<u64> {
    let is_canonical = match digits {
        [] => false,
        [b'0', _, ..] => false,
        _ => digits.len() <= MAX_SEQUENCE_DIGITS && digits.iter().all(u8::is_ascii_digit),
    };
    if !is_canonical {
        return None;
    }
    let value = digits
        .iter()
        .fold(0, |value, digit| value * 10 + u64::from(digit - b'0'));
    (value <= MAX_SEQUENCE).then_some(value)
}

fn is_integrity(integrity: &[u8]) -> bool {
    integrity.len() == INTEGRITY_LEN
        && integrity
            .strip_prefix(INTEGRITY_PREFIX)
            .and_then(|hash| hash.strip_suffix(b"=="))
            .is_some_and(|hash| {
                hash.iter()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/'))
            })
}
