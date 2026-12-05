use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub keeper: Pubkey,
    pub token_mint: Pubkey,
    pub usdc_mint: Pubkey,
    pub pool_token: Pubkey,
    pub pool_usdc: Pubkey,
    pub cap_amount: u64,
    pub mock_rate_numerator: u64,
    pub mock_rate_denominator: u64,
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
    pub usdc_mint: Pubkey,
    pub amount: u64,
    pub destination: Pubkey,
    pub stop_bps: u16,
    pub liquidity_drop_bps: u16,
    pub slippage_bps: u16,
    pub expiry: i64,
    pub created_at: i64,
    pub status: MandateStatus,
    pub bump: u8,
}