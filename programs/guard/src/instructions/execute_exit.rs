use anchor_lang::prelude::*;
use anchor_lang::solana_program::program_option::COption;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::error::GuardError;
use crate::events::ExitExecuted;
use crate::math;
use crate::state::{GlobalConfig, Mandate, MandateStatus, PriceAccount, TokenConfig};

#[derive(Accounts)]
pub struct ExecuteExit<'info> {
    pub keeper: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = config.bump)]
    pub config: Account<'info, GlobalConfig>,
    #[account(
        seeds = [TOKEN_SEED, token_config.mint.as_ref()],
        bump = token_config.bump
    )]
    pub token_config: Account<'info, TokenConfig>,
    #[account(
        seeds = [PRICE_SEED, token_config.mint.as_ref()],
        bump = price.bump
    )]
    pub price: Account<'info, PriceAccount>,
    #[account(
        mut,
        seeds = [MANDATE_SEED, mandate.owner.as_ref(), mandate.token_mint.as_ref()],
        bump = mandate.bump,
        has_one = owner
    )]
    pub mandate: Account<'info, Mandate>,
    /// CHECK: the order owner. The mandate has_one check binds it.
    pub owner: UncheckedAccount<'info>,
    /// CHECK: the per-order delegate PDA. It holds no data.
    #[account(seeds = [AUTHORITY_SEED, mandate.key().as_ref()], bump)]
    pub authority: UncheckedAccount<'info>,
    #[account(mut)]
    pub owner_token: Account<'info, TokenAccount>,
    #[account(mut)]
    pub destination: Account<'info, TokenAccount>,
    #[account(mut)]
    pub pool_token: Account<'info, TokenAccount>,
    #[account(mut)]
    pub pool_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_execute_exit(
    ctx: Context<ExecuteExit>,
    mandate_id: u64,
    quoted_usdc_out: u64,
    trigger_price: i64,
) -> Result<()> {
    let config = &ctx.accounts.config;
    let token_config = &ctx.accounts.token_config;
    let price = &ctx.accounts.price;
    let now = Clock::get()?.unix_timestamp;

    require_keys_eq!(
        ctx.accounts.keeper.key(),
        config.keeper,
        GuardError::Unauthorized
    );
    require_keys_eq!(
        token_config.mint,
        ctx.accounts.mandate.token_mint,
        GuardError::TokenConfigMismatch
    );
    require_keys_eq!(
        price.mint,
        token_config.mint,
        GuardError::TokenConfigMismatch
    );

    let mandate = &mut ctx.accounts.mandate;
    require!(
        mandate.status == MandateStatus::Active,
        GuardError::MandateNotActive
    );
    require!(now <= mandate.expiry, GuardError::MandateExpired);
    require!(
        mandate.mandate_id == mandate_id,
        GuardError::MandateIdMismatch
    );
    require!(price.price > 0, GuardError::PriceInvalid);
    require!(
        price.publish_time > 0 && price.publish_time <= now + MAX_ALLOWED_FUTURE,
        GuardError::PriceFuture
    );
    require!(
        now.saturating_sub(price.publish_time) <= token_config.max_price_age,
        GuardError::PriceStale
    );

    require_keys_eq!(
        ctx.accounts.owner.key(),
        mandate.owner,
        GuardError::WrongTokenOwner
    );
    require_keys_eq!(
        ctx.accounts.owner_token.key(),
        mandate.owner_token,
        GuardError::WrongTokenAccount
    );
    require_keys_eq!(
        ctx.accounts.owner_token.owner,
        mandate.owner,
        GuardError::WrongTokenOwner
    );
    require_keys_eq!(
        ctx.accounts.owner_token.mint,
        token_config.mint,
        GuardError::WrongMint
    );
    require_keys_eq!(
        ctx.accounts.destination.key(),
        mandate.destination,
        GuardError::WrongDestination
    );
    require_keys_eq!(
        ctx.accounts.destination.owner,
        mandate.owner,
        GuardError::WrongDestination
    );
    require_keys_eq!(
        ctx.accounts.destination.mint,
        config.usdc_mint,
        GuardError::WrongDestination
    );

    require_keys_eq!(
        ctx.accounts.pool_token.key(),
        token_config.pool_token,
        GuardError::InvalidPool
    );
    require_keys_eq!(
        ctx.accounts.pool_usdc.key(),
        token_config.pool_usdc,
        GuardError::InvalidPool
    );
    require_keys_eq!(
        ctx.accounts.pool_token.owner,
        config.key(),
        GuardError::InvalidPool
    );
    require_keys_eq!(
        ctx.accounts.pool_usdc.owner,
        config.key(),
        GuardError::InvalidPool
    );
    require_keys_eq!(
        ctx.accounts.pool_token.mint,
        token_config.mint,
        GuardError::InvalidPool
    );
    require_keys_eq!(
        ctx.accounts.pool_usdc.mint,
        config.usdc_mint,
        GuardError::InvalidPool
    );

    require!(
        ctx.accounts.owner_token.amount >= mandate.amount,
        GuardError::InvalidAmount
    );
    require!(
        ctx.accounts.owner_token.delegate == COption::Some(ctx.accounts.authority.key()),
        GuardError::DelegateMissing
    );
    require!(
        ctx.accounts.owner_token.delegated_amount >= mandate.amount,
        GuardError::DelegateAmountTooLow
    );

    require!(trigger_price > 0, GuardError::TriggerInvalid);
    require!(
        trigger_price <= price.price.saturating_mul(2),
        GuardError::TriggerInvalid
    );
    require!(
        price.price <= trigger_price,
        GuardError::TriggerNotReached
    );

    let at_trigger = math::usdc_out(
        mandate.amount,
        trigger_price,
        price.exponent,
        token_config.token_decimals,
        config.usdc_decimals,
    )?;
    let floor = math::floor_out(at_trigger, mandate.slippage_bps)?;
    require!(
        quoted_usdc_out >= floor,
        GuardError::SlippageExceeded
    );
    require!(
        quoted_usdc_out <= ctx.accounts.pool_usdc.amount,
        GuardError::PoolInsufficient
    );

    let amount = mandate.amount;
    let mandate_key = mandate.key();
    let owner_key = mandate.owner;
    let mint_key = token_config.mint;

    let authority_seeds: &[&[u8]] = &[
        AUTHORITY_SEED,
        mandate_key.as_ref(),
        &[ctx.bumps.authority],
    ];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.owner_token.to_account_info(),
                to: ctx.accounts.pool_token.to_account_info(),
                authority: ctx.accounts.authority.to_account_info(),
            },
            &[authority_seeds],
        ),
        amount,
    )?;

    let config_seeds: &[&[u8]] = &[GLOBAL_SEED, &[config.bump]];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.pool_usdc.to_account_info(),
                to: ctx.accounts.destination.to_account_info(),
                authority: config.to_account_info(),
            },
            &[config_seeds],
        ),
        quoted_usdc_out,
    )?;

    mandate.status = MandateStatus::Exited;
    mandate.usdc_out = quoted_usdc_out;
    mandate.exit_price = price.price;
    mandate.exit_time = now;

    emit!(ExitExecuted {
        mandate: mandate_key,
        owner: owner_key,
        mint: mint_key,
        amount_in: amount,
        amount_out: quoted_usdc_out,
        price: price.price,
        trigger_price,
        exponent: price.exponent,
        publish_time: price.publish_time,
        timestamp: now,
    });
    Ok(())
}