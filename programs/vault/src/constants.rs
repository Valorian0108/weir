use anchor_lang::prelude::*;

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";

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