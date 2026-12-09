use anchor_lang::prelude::*;

#[constant]
pub const GLOBAL_SEED: &[u8] = b"global";

#[constant]
pub const TOKEN_SEED: &[u8] = b"token";

#[constant]
pub const HISTORY_SEED: &[u8] = b"history";

pub const JUPITER_PROGRAM: Pubkey =
    pubkey!("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");

#[constant]
pub const MANDATE_SEED: &[u8] = b"mandate";

#[constant]
pub const AUTHORITY_SEED: &[u8] = b"authority";

#[constant]
pub const POOL_TOKEN_SEED: &[u8] = b"pool_token";

#[constant]
pub const POOL_USDC_SEED: &[u8] = b"pool_usdc";

pub const BPS_DENOMINATOR: u16 = 10_000;

/// The USD price is stored with nine decimals. Six decimals would round
/// BONK and PEPE, which trade below one cent, by several percent.
pub const PRICE_DECIMALS: u8 = 9;

pub const MAX_FEE_BPS: u16 = 100;
pub const MAX_PRICE_AGE_LIMIT: i64 = 600;
pub const MAX_ALLOWED_FUTURE: i64 = 60;
pub const MAX_SAMPLE_GAP: i64 = 120;
pub const MAX_SAMPLES: usize = 32;
pub const MAX_SYNC_BATCH: usize = 8;
pub const MIN_TRIGGER_GAP: i64 = 30;
pub const MAX_STOP_BPS: u16 = 9_000;
pub const MAX_SLIPPAGE_BPS: u16 = 2_000;
pub const MAX_DEPTH_DROP_BPS: u16 = 9_000;
pub const MIN_DEPTH_FLOOR_USD: u64 = 1_000 * 1_000_000_000;

pub const TRIGGER_PRICE: u8 = 0;
pub const TRIGGER_DEPTH: u8 = 1;