use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::constants::GLOBAL_SEED;
use crate::error::GuardError;
use crate::events::GlobalInitialized;
use crate::state::GlobalConfig;

#[derive(Accounts)]
pub struct InitializeGlobalConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + GlobalConfig::INIT_SPACE,
        seeds = [GLOBAL_SEED],
        bump
    )]
    pub config: Account<'info, GlobalConfig>,
    pub usdc_mint: Account<'info, Mint>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_global_config(
    ctx: Context<InitializeGlobalConfig>,
    keeper: Pubkey,
) -> Result<()> {
    require_keys_neq!(keeper, Pubkey::default(), GuardError::InvalidConfig);
    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.keeper = keeper;
    config.usdc_mint = ctx.accounts.usdc_mint.key();
    config.usdc_decimals = ctx.accounts.usdc_mint.decimals;
    config.bump = ctx.bumps.config;
    emit!(GlobalInitialized {
        admin: config.admin,
        keeper,
        usdc_mint: config.usdc_mint,
    });
    Ok(())
}