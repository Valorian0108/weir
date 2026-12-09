use anchor_lang::prelude::*;
use anchor_lang::solana_program::program_option::COption;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::error::GuardError;
use crate::events::MandateCreated;
use crate::math;
use crate::state::{GlobalConfig, Mandate, MandateStatus, PriceAccount, TokenConfig};

#[derive(Accounts)]
pub struct CreateMandate<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = config.bump)]
    pub config: Account<'info, GlobalConfig>,
    pub mint: Account<'info, Mint>,
    #[account(
        seeds = [TOKEN_SEED, mint.key().as_ref()],
        bump = token_config.bump,
        has_one = mint
    )]
    pub token_config: Account<'info, TokenConfig>,
    #[account(
        seeds = [PRICE_SEED, mint.key().as_ref()],
        bump = price.bump
    )]
    pub price: Account<'info, PriceAccount>,
    #[account(
        init,
        payer = owner,
        space = 8 + Mandate::INIT_SPACE,
        seeds = [MANDATE_SEED, owner.key().as_ref(), mint.key().as_ref()],
        bump
    )]
    pub mandate: Account<'info, Mandate>,
    /// CHECK: the per-order delegate PDA. It holds no data; the SPL approve names it.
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
    let config = &ctx.accounts.config;
    let token_config = &ctx.accounts.token_config;
    let price = &ctx.accounts.price;
    let now = Clock::get()?.unix_timestamp;

    require_keys_eq!(
        token_config.mint,
        ctx.accounts.mint.key(),
        GuardError::TokenConfigMismatch
    );
    require_keys_eq!(
        price.mint,
        ctx.accounts.mint.key(),
        GuardError::TokenConfigMismatch
    );
    require_eq!(
        ctx.accounts.mint.decimals,
        token_config.token_decimals,
        GuardError::WrongMint
    );
    require!(amount > 0, GuardError::InvalidAmount);
    require!(
        stop_bps > 0 && stop_bps <= BPS_DENOMINATOR,
        GuardError::InvalidBps
    );
    require!(
        liquidity_drop_bps > 0 && liquidity_drop_bps <= BPS_DENOMINATOR,
        GuardError::InvalidBps
    );
    require!(
        slippage_bps <= BPS_DENOMINATOR,
        GuardError::InvalidBps
    );
    require!(expiry > now, GuardError::InvalidExpiry);
    require!(
        price.publish_time > 0 && price.publish_time <= now + MAX_ALLOWED_FUTURE,
        GuardError::PriceStale
    );
    require!(
        now.saturating_sub(price.publish_time) <= MAX_CREATE_PRICE_AGE,
        GuardError::PriceStale
    );
    require!(price.price > 0, GuardError::PriceInvalid);

    let owner_token = &ctx.accounts.owner_token;
    require_keys_eq!(
        owner_token.owner,
        ctx.accounts.owner.key(),
        GuardError::WrongTokenOwner
    );
    require_keys_eq!(
        owner_token.mint,
        token_config.mint,
        GuardError::WrongMint
    );
    require!(owner_token.amount >= amount, GuardError::InvalidAmount);
    require!(
        owner_token.delegate == COption::Some(ctx.accounts.authority.key()),
        GuardError::DelegateMissing
    );
    require!(
        owner_token.delegated_amount >= amount,
        GuardError::DelegateAmountTooLow
    );

    let destination = &ctx.accounts.destination;
    require_keys_eq!(
        destination.owner,
        ctx.accounts.owner.key(),
        GuardError::WrongDestination
    );
    require_keys_eq!(
        destination.mint,
        config.usdc_mint,
        GuardError::WrongDestination
    );

    let value = math::usdc_out(
        amount,
        price.price,
        price.exponent,
        token_config.token_decimals,
        config.usdc_decimals,
    )?;
    require!(value <= token_config.cap_usdc, GuardError::AmountOverCap);

    let mandate = &mut ctx.accounts.mandate;
    mandate.owner = ctx.accounts.owner.key();
    mandate.owner_token = owner_token.key();
    mandate.token_mint = token_config.mint;
    mandate.destination = destination.key();
    mandate.amount = amount;
    mandate.stop_bps = stop_bps;
    mandate.liquidity_drop_bps = liquidity_drop_bps;
    mandate.slippage_bps = slippage_bps;
    mandate.mandate_id = Clock::get()?.slot;
    mandate.created_at = now;
    mandate.expiry = expiry;
    mandate.status = MandateStatus::Active;
    mandate.usdc_out = 0;
    mandate.exit_price = 0;
    mandate.exit_time = 0;
    mandate.bump = ctx.bumps.mandate;

    emit!(MandateCreated {
        mandate: mandate.key(),
        owner: mandate.owner,
        mint: mandate.token_mint,
        amount,
        expiry,
    });
    Ok(())
}