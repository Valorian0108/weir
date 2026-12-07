use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::{
    constants::*,
    error::VaultError,
    state::{Config, Mandate, MandateStatus},
};

#[derive(Accounts)]
pub struct ExecuteExit<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        mut,
        seeds = [MANDATE_SEED, mandate.owner.as_ref(), mandate.token_mint.as_ref()],
        bump = mandate.bump,
        has_one = owner
    )]
    pub mandate: Account<'info, Mandate>,
    /// CHECK: not a signer. The authority PDA signs for the token transfer.
    pub owner: UncheckedAccount<'info>,
    pub keeper: Signer<'info>,
    /// CHECK: derived from the mandate seeds. The SPL delegate check and the transfer authority use this key.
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

pub fn handle_execute_exit(ctx: Context<ExecuteExit>, min_out: u64) -> Result<()> {
    require_keys_eq!(
        ctx.accounts.keeper.key(),
        ctx.accounts.config.keeper,
        VaultError::Unauthorized
    );
    let mandate = &mut ctx.accounts.mandate;
    require!(
        mandate.status == MandateStatus::Active,
        VaultError::MandateNotActive
    );
    let now = Clock::get()?.unix_timestamp;
    require!(now <= mandate.expiry, VaultError::MandateExpired);
    require_keys_eq!(
        ctx.accounts.destination.key(),
        mandate.destination,
        VaultError::WrongDestination
    );
    require_keys_eq!(
        ctx.accounts.owner_token.key(),
        mandate.owner_token,
        VaultError::WrongTokenAccount
    );
    require_keys_eq!(
        ctx.accounts.owner_token.owner,
        mandate.owner,
        VaultError::WrongTokenOwner
    );
    require_keys_eq!(
        ctx.accounts.owner_token.mint,
        mandate.token_mint,
        VaultError::WrongMint
    );
    require_keys_eq!(
        ctx.accounts.pool_token.key(),
        ctx.accounts.config.pool_token,
        VaultError::InvalidPool
    );
    require_keys_eq!(
        ctx.accounts.pool_usdc.key(),
        ctx.accounts.config.pool_usdc,
        VaultError::InvalidPool
    );
    require_keys_eq!(
        ctx.accounts.pool_token.owner,
        ctx.accounts.config.key(),
        VaultError::InvalidPool
    );
    require_keys_eq!(
        ctx.accounts.pool_usdc.owner,
        ctx.accounts.config.key(),
        VaultError::InvalidPool
    );
    require_keys_eq!(
        ctx.accounts.pool_token.mint,
        ctx.accounts.config.token_mint,
        VaultError::InvalidPool
    );
    require_keys_eq!(
        ctx.accounts.pool_usdc.mint,
        ctx.accounts.config.usdc_mint,
        VaultError::InvalidPool
    );
    require!(
        ctx.accounts.owner_token.amount >= mandate.amount,
        VaultError::InvalidAmount
    );
    require!(
        ctx.accounts.owner_token.delegated_amount >= mandate.amount,
        VaultError::DelegateAmountTooLow
    );

    let amount = mandate.amount;
    let mandate_key = mandate.key();
    let owner_key = mandate.owner;
    let expected_out = amount
        .checked_mul(ctx.accounts.config.mock_rate_numerator)
        .ok_or(VaultError::MathOverflow)?
        .checked_div(ctx.accounts.config.mock_rate_denominator)
        .ok_or(VaultError::MathOverflow)?;
    let min_mandate_out = expected_out
        .checked_mul((BPS_DENOMINATOR - mandate.slippage_bps) as u64)
        .ok_or(VaultError::MathOverflow)?
        .checked_div(BPS_DENOMINATOR as u64)
        .ok_or(VaultError::MathOverflow)?;
    require!(min_out >= min_mandate_out, VaultError::SlippageExceeded);
    require!(expected_out >= min_out, VaultError::SlippageExceeded);
    let usdc_out = expected_out;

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

    let config_seeds: &[&[u8]] = &[CONFIG_SEED, &[ctx.accounts.config.bump]];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.pool_usdc.to_account_info(),
                to: ctx.accounts.destination.to_account_info(),
                authority: ctx.accounts.config.to_account_info(),
            },
            &[config_seeds],
        ),
        usdc_out,
    )?;

    mandate.status = MandateStatus::Exited;
    emit!(ExitExecuted {
        mandate: mandate_key,
        owner: owner_key,
        amount_in: amount,
        amount_out: usdc_out,
        min_out,
        timestamp: now,
    });
    Ok(())
}

#[event]
pub struct ExitExecuted {
    pub mandate: Pubkey,
    pub owner: Pubkey,
    pub amount_in: u64,
    pub amount_out: u64,
    pub min_out: u64,
    pub timestamp: i64,
}