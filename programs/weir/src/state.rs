use anchor_lang::prelude::*;
#[cfg(feature = "idl-build")]
use anchor_lang::idl::IdlBuild;
use bytemuck::{Pod, Zeroable};

use crate::constants::MAX_SAMPLES;

/// Where a token's price comes from.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
#[repr(u8)]
pub enum Source {
    Pyth,
    Dex,
    Scripted,
}

impl Default for Source {
    fn default() -> Self {
        Source::Scripted
    }
}

/// What the program falls back to when the primary source is stale.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Fallback {
    Dex,
    None,
}

impl Default for Fallback {
    fn default() -> Self {
        Fallback::None
    }
}

/// What the program compares the primary source against.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum CrossCheck {
    Pyth,
    Dex,
    None,
}

impl Default for CrossCheck {
    fn default() -> Self {
        CrossCheck::None
    }
}

/// The pool layout the program reads.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum PoolKind {
    RaydiumAmmV4,
    OrcaWhirlpool,
    RaydiumClmm,
}

impl Default for PoolKind {
    fn default() -> Self {
        PoolKind::RaydiumAmmV4
    }
}

/// How the exit is routed. The test pool is a devnet mode only.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum RouteKind {
    TestPool,
    Jupiter,
}

impl Default for RouteKind {
    fn default() -> Self {
        RouteKind::TestPool
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum MandateStatus {
    Active,
    Exited,
    Revoked,
    Expired,
}

#[account]
#[derive(InitSpace)]
pub struct GlobalConfig {
    pub admin: Pubkey,
    pub treasury: Pubkey,
    pub usdc_mint: Pubkey,
    pub usdc_decimals: u8,
    pub fee_bps: u16,
    pub paused: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct TokenConfig {
    pub mint: Pubkey,
    pub token_decimals: u8,
    pub primary: Source,
    pub fallback: Fallback,
    pub cross_check: CrossCheck,
    pub pyth_feed_id: [u8; 32],
    pub pyth_account: Pubkey,
    pub pool: Pubkey,
    pub pool_kind: PoolKind,
    pub quote_mint: Pubkey,
    pub quote_decimals: u8,
    pub max_price_age: i64,
    pub max_conf_bps: u16,
    pub max_divergence_bps: u16,
    pub depth_floor_usd: u64,
    pub twap_window: u32,
    pub min_samples: u8,
    pub cap_usdc: u64,
    pub route: RouteKind,
    pub jupiter_program: Pubkey,
    pub test_pool_token: Pubkey,
    pub test_pool_usdc: Pubkey,
    pub bump: u8,
}

/// One observation in the price ring. The source is a u8 so the
/// account can be zero-copy: Pyth is 0, Dex is 1, Scripted is 2.
#[repr(C)]
#[derive(Clone, Copy, Default, Debug, Pod, Zeroable)]
pub struct Sample {
    pub at: i64,
    pub slot: u64,
    pub spot_usd: u64,
    pub twap_usd: u64,
    pub depth_usd: u64,
    pub source: u8,
    pub padding: [u8; 7],
}

#[cfg(feature = "idl-build")]
impl anchor_lang::idl::build::IdlBuild for Sample {}

#[account(zero_copy)]
#[repr(C)]
#[derive(Default)]
pub struct PriceHistory {
    pub mint: Pubkey,
    pub samples: [Sample; MAX_SAMPLES],
    pub head: u8,
    pub count: u8,
    pub head_count_padding: [u8; 6],
    pub seq: u64,
    pub twap_usd: u64,
    pub twap_at: i64,
    pub twap_valid: u8,
    pub twap_valid_padding: [u8; 7],
    pub depth_usd: u64,
    pub depth_at: i64,
    pub spot_usd: u64,
    pub spot_at: i64,
    pub bump: u8,
    pub bump_padding: [u8; 7],
}

#[account]
#[derive(InitSpace)]
pub struct Mandate {
    pub owner: Pubkey,
    pub owner_token: Pubkey,
    pub token_mint: Pubkey,
    pub destination: Pubkey,
    pub amount: u64,
    pub stop_bps: u16,
    pub liquidity_drop_bps: u16,
    pub slippage_bps: u16,
    pub mandate_id: u64,
    pub created_at: i64,
    pub expiry: i64,
    pub status: MandateStatus,
    pub high_twap_usd: u64,
    pub high_at: i64,
    pub high_depth_usd: u64,
    pub depth_high_at: i64,
    pub below_count: u8,
    pub first_below_at: i64,
    pub last_below_at: i64,
    pub depth_below_count: u8,
    pub first_depth_below_at: i64,
    pub last_depth_below_at: i64,
    pub last_sync_at: i64,
    pub last_sync_seq: u64,
    pub sell_price_usd: u64,
    pub exit_twap_usd: u64,
    pub usdc_out: u64,
    pub fee_usdc: u64,
    pub exit_time: i64,
    pub bump: u8,
}

/// The instruction argument for initialize_token_config.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct TokenParams {
    pub primary: Source,
    pub fallback: Fallback,
    pub cross_check: CrossCheck,
    pub pyth_feed_id: [u8; 32],
    pub pyth_account: Pubkey,
    pub pool: Pubkey,
    pub pool_kind: PoolKind,
    pub quote_mint: Pubkey,
    pub quote_decimals: u8,
    pub max_price_age: i64,
    pub max_conf_bps: u16,
    pub max_divergence_bps: u16,
    pub depth_floor_usd: u64,
    pub twap_window: u32,
    pub min_samples: u8,
    pub cap_usdc: u64,
    pub route: RouteKind,
    pub jupiter_program: Pubkey,
}