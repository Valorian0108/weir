use anchor_lang::prelude::*;

#[event]
pub struct GlobalInitialized {
    pub admin: Pubkey,
    pub keeper: Pubkey,
    pub usdc_mint: Pubkey,
}

#[event]
pub struct TokenInitialized {
    pub mint: Pubkey,
    pub pool_token: Pubkey,
    pub pool_usdc: Pubkey,
    pub price_account: Pubkey,
    pub cap_usdc: u64,
}

#[event]
pub struct MandateCreated {
    pub mandate: Pubkey,
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    pub expiry: i64,
}

#[event]
pub struct PriceUpdated {
    pub mint: Pubkey,
    pub price: i64,
    pub exponent: i32,
    pub publish_time: i64,
}

#[event]
pub struct ExitExecuted {
    pub mandate: Pubkey,
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub amount_in: u64,
    pub amount_out: u64,
    pub price: i64,
    pub trigger_price: i64,
    pub exponent: i32,
    pub publish_time: i64,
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
pub struct MandateClosed {
    pub mandate: Pubkey,
    pub owner: Pubkey,
    pub mint: Pubkey,
}