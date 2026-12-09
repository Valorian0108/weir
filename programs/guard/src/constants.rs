use anchor_lang::prelude::*;

#[constant]
pub const GLOBAL_SEED: &[u8] = b"global";

#[constant]
pub const TOKEN_SEED: &[u8] = b"token";

#[constant]
pub const PRICE_SEED: &[u8] = b"price";

#[constant]
pub const MANDATE_SEED: &[u8] = b"mandate";

#[constant]
pub const AUTHORITY_SEED: &[u8] = b"authority";

#[constant]
pub const POOL_TOKEN_SEED: &[u8] = b"pool_token";

#[constant]
pub const POOL_USDC_SEED: &[u8] = b"pool_usdc";

#[constant]
pub const BPS_DENOMINATOR: u16 = 10_000;

pub const MAX_CREATE_PRICE_AGE: i64 = 300;
pub const MAX_ALLOWED_FUTURE: i64 = 60;
pub const MIN_EXPONENT: i32 = -12;
pub const MAX_EXPONENT: i32 = 0;
pub const PRICE_BAND_FACTOR: i128 = 10;
pub const MAX_PRICE_AGE_LIMIT: i64 = 3_600;