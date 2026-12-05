use anchor_lang::prelude::*;

use crate::{constants::*, error::VaultError, state::Config};

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + Config::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_config(
    ctx: Context<InitializeConfig>,
    token_mint: Pubkey,
    usdc_mint: Pubkey,
    pool_token: Pubkey,
    pool_usdc: Pubkey,
    keeper: Pubkey,
    cap_amount: u64,
    mock_rate_numerator: u64,
    mock_rate_denominator: u64,
) -> Result<()> {
    require!(cap_amount > 0, VaultError::InvalidAmount);
    require!(
        mock_rate_numerator > 0 && mock_rate_denominator > 0,
        VaultError::InvalidConfig
    );
    require_keys_neq!(token_mint, usdc_mint, VaultError::InvalidConfig);
    require_keys_neq!(keeper, Pubkey::default(), VaultError::InvalidConfig);
    require_keys_neq!(pool_token, pool_usdc, VaultError::InvalidConfig);

    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.keeper = keeper;
    config.token_mint = token_mint;
    config.usdc_mint = usdc_mint;
    config.pool_token = pool_token;
    config.pool_usdc = pool_usdc;
    config.cap_amount = cap_amount;
    config.mock_rate_numerator = mock_rate_numerator;
    config.mock_rate_denominator = mock_rate_denominator;
    config.bump = ctx.bumps.config;
    Ok(())
}