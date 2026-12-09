use anchor_lang::prelude::*;

use crate::state::Source;

#[event]
pub struct GlobalInitialized {
    pub admin: Pubkey,
    pub treasury: Pubkey,
    pub usdc_mint: Pubkey,
    pub fee_bps: u16,
}

#[event]
pub struct TokenInitialized {
    pub mint: Pubkey,
    pub primary: Source,
    pub pool: Pubkey,
    pub cap_usdc: u64,
}

#[event]
pub struct MandateCreated {
    pub mandate: Pubkey,
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    pub high_twap_usd: u64,
    pub expiry: i64,
}

#[event]
pub struct PriceObserved {
    pub mint: Pubkey,
    pub spot_usd: u64,
    pub twap_usd: u64,
    pub depth_usd: u64,
    pub source: Source,
    pub at: i64,
    pub seq: u64,
}

#[event]
pub struct MandateSynced {
    pub mandate: Pubkey,
    pub high_twap_usd: u64,
    pub twap_usd: u64,
    pub below_count: u8,
    pub depth_below_count: u8,
    pub at: i64,
}

#[event]
pub struct ExitExecuted {
    pub mandate: Pubkey,
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub amount_in: u64,
    pub gross_usdc: u64,
    pub fee_usdc: u64,
    pub net_usdc: u64,
    pub high_twap_usd: u64,
    pub sell_price_usd: u64,
    pub twap_usd: u64,
    pub depth_usd: u64,
    pub trigger: u8,
    pub timestamp: i64,
}

#[event]
pub struct Revoked {
    pub mandate: Pubkey,
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub timestamp: i64,
}

#[event]
pub struct Expired {
    pub mandate: Pubkey,
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub timestamp: i64,
}

#[event]
pub struct MandateClosed {
    pub mandate: Pubkey,
    pub owner: Pubkey,
    pub mint: Pubkey,
}