use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct GlobalConfig {
    pub admin: Pubkey,
    pub keeper: Pubkey,
    pub usdc_mint: Pubkey,
    pub usdc_decimals: u8,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct TokenConfig {
    pub mint: Pubkey,
    pub pool_token: Pubkey,
    pub pool_usdc: Pubkey,
    pub price_account: Pubkey,
    pub token_decimals: u8,
    pub cap_usdc: u64,
    pub max_price_age: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct PriceAccount {
    pub mint: Pubkey,
    pub price: i64,
    pub exponent: i32,
    pub publish_time: i64,
    pub slot: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum MandateStatus {
    Active,
    Exited,
    Revoked,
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
    pub usdc_out: u64,
    pub exit_price: i64,
    pub exit_time: i64,
    pub bump: u8,
}