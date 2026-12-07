use anchor_lang::prelude::*;
use anchor_lang::solana_program::program_option::COption;
use anchor_spl::token::{Token, TokenAccount};

use crate::{
    constants::*,
    error::VaultError,
    state::{Config, Mandate, MandateStatus},
};

#[derive(Accounts)]
pub struct CreateMandate<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = owner,
        space = 8 + Mandate::INIT_SPACE,
        seeds = [MANDATE_SEED, owner.key().as_ref(), config.token_mint.as_ref()],
        bump
    )]
    pub mandate: Account<'info, Mandate>,
    /// CHECK: derived from the mandate seeds. The SPL delegate check compares this key.
    #[account(seeds = [AUTHORITY_SEED, mandate.key().as_ref()], bump)]
    pub authority: UncheckedAccount<'info>,
    pub owner_token: Account<'info, TokenAccount>,
    pub destination: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_mandate(
    ctx: Context<CreateMandate>,
    amount: u64,
    stop_bps: u16,
    liquidity_drop_bps: u16,
    slippage_bps: u16,
    expiry: i64,
) -> Result<()> {
    require!(amount > 0, VaultError::InvalidAmount);
    require!(
        amount <= ctx.accounts.config.cap_amount,
        VaultError::AmountOverCap
    );
    require!(
        stop_bps > 0 && stop_bps <= BPS_DENOMINATOR,
        VaultError::InvalidBps
    );
    require!(
        liquidity_drop_bps > 0 && liquidity_drop_bps <= BPS_DENOMINATOR,
        VaultError::InvalidBps
    );
    require!(
        slippage_bps <= BPS_DENOMINATOR,
        VaultError::InvalidBps
    );
    let now = Clock::get()?.unix_timestamp;
    require!(expiry > now, VaultError::InvalidExpiry);

    let owner_token = &ctx.accounts.owner_token;
    require_keys_eq!(
        owner_token.owner,
        ctx.accounts.owner.key(),
        VaultError::WrongTokenOwner
    );
    require_keys_eq!(
        owner_token.mint,
        ctx.accounts.config.token_mint,
        VaultError::WrongMint
    );
    require!(
        owner_token.amount >= amount,
        VaultError::InvalidAmount
    );
    require!(
        owner_token.delegate == COption::Some(ctx.accounts.authority.key()),
        VaultError::DelegateMissing
    );
    require!(
        owner_token.delegated_amount >= amount,
        VaultError::DelegateAmountTooLow
    );

    let destination = &ctx.accounts.destination;
    require_keys_eq!(
        destination.owner,
        ctx.accounts.owner.key(),
        VaultError::WrongDestination
    );
    require_keys_eq!(
        destination.mint,
        ctx.accounts.config.usdc_mint,
        VaultError::WrongDestination
    );

    let mandate = &mut ctx.accounts.mandate;
    mandate.owner = ctx.accounts.owner.key();
    mandate.owner_token = ctx.accounts.owner_token.key();
    mandate.token_mint = ctx.accounts.config.token_mint;
    mandate.usdc_mint = ctx.accounts.config.usdc_mint;
    mandate.amount = amount;
    mandate.destination = ctx.accounts.destination.key();
    mandate.stop_bps = stop_bps;
    mandate.liquidity_drop_bps = liquidity_drop_bps;
    mandate.slippage_bps = slippage_bps;
    mandate.expiry = expiry;
    mandate.created_at = now;
    mandate.status = MandateStatus::Active;
    mandate.bump = ctx.bumps.mandate;
    Ok(())
}