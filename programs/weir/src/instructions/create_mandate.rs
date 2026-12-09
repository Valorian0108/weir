use anchor_lang::prelude::*;
use anchor_lang::solana_program::program_option::COption;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::error::WeirError;
use crate::events::MandateCreated;
use crate::math;
use crate::state::{GlobalConfig, Mandate, MandateStatus, PriceHistory, TokenConfig};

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
        seeds = [HISTORY_SEED, mint.key().as_ref()],
        bump
    )]
    pub history: AccountLoader<'info, PriceHistory>,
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
    let history = ctx.accounts.history.load()?;
    let now = Clock::get()?.unix_timestamp;
    require!(!config.paused, WeirError::Paused);
    require_keys_eq!(
        token_config.mint,
        ctx.accounts.mint.key(),
        WeirError::TokenConfigMismatch
    );
    require_keys_eq!(
        history.mint,
        ctx.accounts.mint.key(),
        WeirError::TokenConfigMismatch
    );
    require_eq!(
        ctx.accounts.mint.decimals,
        token_config.token_decimals,
        WeirError::WrongMint
    );
    require!(history.twap_valid != 0, WeirError::HistoryNotReady);
    require!(history.twap_usd > 0, WeirError::HighNotSet);
    require!(
        now.saturating_sub(history.twap_at) <= token_config.max_price_age,
        WeirError::HistoryStale
    );
    require!(
        history.depth_usd >= token_config.depth_floor_usd,
        WeirError::PoolTooThin
    );
    require!(amount > 0, WeirError::InvalidAmount);
    require!(
        stop_bps > 0 && stop_bps <= MAX_STOP_BPS,
        WeirError::InvalidBps
    );
    require!(
        liquidity_drop_bps > 0 && liquidity_drop_bps <= MAX_DEPTH_DROP_BPS,
        WeirError::InvalidBps
    );
    require!(
        slippage_bps <= MAX_SLIPPAGE_BPS,
        WeirError::InvalidBps
    );
    require!(expiry > now, WeirError::InvalidExpiry);

    let owner_token = &ctx.accounts.owner_token;
    require_keys_eq!(
        owner_token.owner,
        ctx.accounts.owner.key(),
        WeirError::WrongTokenOwner
    );
    require_keys_eq!(
        owner_token.mint,
        token_config.mint,
        WeirError::WrongMint
    );
    require!(owner_token.amount >= amount, WeirError::InvalidAmount);
    require!(
        owner_token.delegate == COption::Some(ctx.accounts.authority.key()),
        WeirError::DelegateMissing
    );
    require!(
        owner_token.delegated_amount >= amount,
        WeirError::DelegateAmountTooLow
    );

    let destination = &ctx.accounts.destination;
    require_keys_eq!(
        destination.owner,
        ctx.accounts.owner.key(),
        WeirError::WrongDestination
    );
    require_keys_eq!(
        destination.mint,
        config.usdc_mint,
        WeirError::WrongDestination
    );

    let value = math::usdc_out(
        amount,
        history.twap_usd,
        token_config.token_decimals,
        config.usdc_decimals,
    )?;
    require!(value <= token_config.cap_usdc, WeirError::AmountOverCap);

    let sell_price = math::sell_price(history.twap_usd, stop_bps)?;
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
    mandate.high_twap_usd = history.twap_usd;
    mandate.high_at = history.twap_at;
    mandate.high_depth_usd = history.depth_usd;
    mandate.depth_high_at = history.depth_at;
    mandate.below_count = 0;
    mandate.first_below_at = 0;
    mandate.last_below_at = 0;
    mandate.depth_below_count = 0;
    mandate.first_depth_below_at = 0;
    mandate.last_depth_below_at = 0;
    mandate.last_sync_at = now;
    mandate.last_sync_seq = history.seq;
    mandate.sell_price_usd = sell_price;
    mandate.exit_twap_usd = 0;
    mandate.usdc_out = 0;
    mandate.fee_usdc = 0;
    mandate.exit_time = 0;
    mandate.bump = ctx.bumps.mandate;

    emit!(MandateCreated {
        mandate: mandate.key(),
        owner: mandate.owner,
        mint: mandate.token_mint,
        amount,
        high_twap_usd: mandate.high_twap_usd,
        expiry,
    });
    Ok(())
}