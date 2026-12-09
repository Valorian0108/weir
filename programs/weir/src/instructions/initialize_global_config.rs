use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, TokenAccount};

use crate::constants::{GLOBAL_SEED, MAX_FEE_BPS};
use crate::error::WeirError;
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
    pub treasury: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_global_config(
    ctx: Context<InitializeGlobalConfig>,
    treasury: Pubkey,
    fee_bps: u16,
) -> Result<()> {
    require!(fee_bps <= MAX_FEE_BPS, WeirError::FeeTooHigh);
    require_keys_eq!(
        ctx.accounts.treasury.key(),
        treasury,
        WeirError::TreasuryMismatch
    );
    require_keys_eq!(
        ctx.accounts.treasury.mint,
        ctx.accounts.usdc_mint.key(),
        WeirError::WrongMint
    );
    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.treasury = treasury;
    config.usdc_mint = ctx.accounts.usdc_mint.key();
    config.usdc_decimals = ctx.accounts.usdc_mint.decimals;
    config.fee_bps = fee_bps;
    config.paused = false;
    config.bump = ctx.bumps.config;
    emit!(GlobalInitialized {
        admin: config.admin,
        treasury,
        usdc_mint: config.usdc_mint,
        fee_bps,
    });
    Ok(())
}