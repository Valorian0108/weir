use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;
use anchor_lang::solana_program::program_option::COption;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::error::WeirError;
use crate::events::ExitExecuted;
use crate::math;
use crate::oracle::read_token;
use crate::state::{
    GlobalConfig, Mandate, MandateStatus, PriceHistory, RouteKind, TokenConfig,
};

#[derive(Accounts)]
pub struct ExecuteExit<'info> {
    #[account(mut)]
    pub caller: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = config.bump)]
    pub config: Box<Account<'info, GlobalConfig>>,
    #[account(
        seeds = [TOKEN_SEED, token_config.mint.as_ref()],
        bump = token_config.bump
    )]
    pub token_config: Box<Account<'info, TokenConfig>>,
    #[account(
        seeds = [HISTORY_SEED, token_config.mint.as_ref()],
        bump
    )]
    pub history: AccountLoader<'info, PriceHistory>,
    #[account(
        mut,
        seeds = [MANDATE_SEED, mandate.owner.as_ref(), mandate.token_mint.as_ref()],
        bump = mandate.bump,
        has_one = owner
    )]
    pub mandate: Box<Account<'info, Mandate>>,
    /// CHECK: the order owner, bound by the mandate has_one.
    pub owner: UncheckedAccount<'info>,
    /// CHECK: the per-order delegate PDA. It holds no data.
    #[account(seeds = [AUTHORITY_SEED, mandate.key().as_ref()], bump)]
    pub authority: UncheckedAccount<'info>,
    #[account(mut)]
    pub owner_token: Account<'info, TokenAccount>,
    #[account(mut)]
    pub destination: Account<'info, TokenAccount>,
    #[account(mut)]
    pub test_pool_token: Account<'info, TokenAccount>,
    #[account(mut)]
    pub test_pool_usdc: Account<'info, TokenAccount>,
    #[account(mut)]
    pub treasury: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_execute_exit<'a>(
    ctx: Context<'a, ExecuteExit<'a>>,
    mandate_id: u64,
    quoted_usdc_out: u64,
    trigger: u8,
    route_data: Vec<u8>,
) -> Result<()> {
    let config = &ctx.accounts.config;
    let token_config = &ctx.accounts.token_config;
    let history = ctx.accounts.history.load()?;
    let now = Clock::get()?.unix_timestamp;

    require!(!config.paused, WeirError::Paused);
    require_keys_eq!(
        token_config.mint,
        ctx.accounts.mandate.token_mint,
        WeirError::TokenConfigMismatch
    );
    require_keys_eq!(
        history.mint,
        token_config.mint,
        WeirError::TokenConfigMismatch
    );
    require!(
        ctx.accounts.mandate.mandate_id == mandate_id,
        WeirError::MandateIdMismatch
    );
    require!(
        ctx.accounts.mandate.status == MandateStatus::Active,
        WeirError::MandateNotActive
    );
    require!(
        now <= ctx.accounts.mandate.expiry,
        WeirError::MandateExpired
    );
    require!(history.twap_valid != 0, WeirError::HistoryNotReady);
    require!(
        now.saturating_sub(history.twap_at) <= token_config.max_price_age,
        WeirError::HistoryStale
    );
    require!(
        ctx.accounts.mandate.high_twap_usd > 0,
        WeirError::HighNotSet
    );

    let sell_price = math::sell_price(
        ctx.accounts.mandate.high_twap_usd,
        ctx.accounts.mandate.stop_bps,
    )?;
    let depth_line = math::depth_line(
        ctx.accounts.mandate.high_depth_usd,
        ctx.accounts.mandate.liquidity_drop_bps,
    )?;

    match trigger {
        TRIGGER_PRICE => {
            require!(
                ctx.accounts.mandate.below_count >= 2,
                WeirError::ConfirmationMissing
            );
            require!(
                ctx.accounts
                    .mandate
                    .last_below_at
                    .saturating_sub(ctx.accounts.mandate.first_below_at)
                    >= MIN_TRIGGER_GAP,
                WeirError::ConfirmationTooSoon
            );
            require!(
                history.twap_usd <= sell_price,
                WeirError::TriggerNotReached
            );
        }
        TRIGGER_DEPTH => {
            require!(
                ctx.accounts.mandate.depth_below_count >= 2,
                WeirError::ConfirmationMissing
            );
            require!(
                ctx.accounts
                    .mandate
                    .last_depth_below_at
                    .saturating_sub(ctx.accounts.mandate.first_depth_below_at)
                    >= MIN_TRIGGER_GAP,
                WeirError::ConfirmationTooSoon
            );
            require!(
                history.depth_usd <= depth_line,
                WeirError::DepthTriggerNotReached
            );
        }
        _ => return Err(WeirError::TriggerInvalid.into()),
    }

    require_keys_eq!(
        ctx.accounts.owner.key(),
        ctx.accounts.mandate.owner,
        WeirError::WrongTokenOwner
    );
    require_keys_eq!(
        ctx.accounts.owner_token.key(),
        ctx.accounts.mandate.owner_token,
        WeirError::WrongTokenAccount
    );
    require_keys_eq!(
        ctx.accounts.owner_token.owner,
        ctx.accounts.mandate.owner,
        WeirError::WrongTokenOwner
    );
    require_keys_eq!(
        ctx.accounts.owner_token.mint,
        token_config.mint,
        WeirError::WrongMint
    );
    require!(
        ctx.accounts.owner_token.amount >= ctx.accounts.mandate.amount,
        WeirError::InvalidAmount
    );
    require!(
        ctx.accounts.owner_token.delegate
            == COption::Some(ctx.accounts.authority.key()),
        WeirError::DelegateMissing
    );
    require!(
        ctx.accounts.owner_token.delegated_amount >= ctx.accounts.mandate.amount,
        WeirError::DelegateAmountTooLow
    );
    require_keys_eq!(
        ctx.accounts.destination.key(),
        ctx.accounts.mandate.destination,
        WeirError::WrongDestination
    );
    require_keys_eq!(
        ctx.accounts.destination.owner,
        ctx.accounts.mandate.owner,
        WeirError::WrongDestination
    );
    require_keys_eq!(
        ctx.accounts.destination.mint,
        config.usdc_mint,
        WeirError::WrongDestination
    );
    require_keys_eq!(
        ctx.accounts.test_pool_token.key(),
        token_config.test_pool_token,
        WeirError::PoolMismatch
    );
    require_keys_eq!(
        ctx.accounts.test_pool_token.owner,
        config.key(),
        WeirError::PoolMismatch
    );
    require_keys_eq!(
        ctx.accounts.test_pool_token.mint,
        token_config.mint,
        WeirError::PoolMismatch
    );
    require_keys_eq!(
        ctx.accounts.test_pool_usdc.key(),
        token_config.test_pool_usdc,
        WeirError::PoolMismatch
    );
    require_keys_eq!(
        ctx.accounts.test_pool_usdc.owner,
        config.key(),
        WeirError::PoolMismatch
    );
    require_keys_eq!(
        ctx.accounts.test_pool_usdc.mint,
        config.usdc_mint,
        WeirError::PoolMismatch
    );
    require_keys_eq!(
        ctx.accounts.treasury.key(),
        config.treasury,
        WeirError::TreasuryMismatch
    );
    require_keys_eq!(
        ctx.accounts.treasury.mint,
        config.usdc_mint,
        WeirError::TreasuryMismatch
    );

    let expected = math::usdc_out(
        ctx.accounts.mandate.amount,
        sell_price,
        token_config.token_decimals,
        config.usdc_decimals,
    )?;
    let floor = math::floor_out(expected, ctx.accounts.mandate.slippage_bps)?;

    let (gross, fee, net) = match token_config.route {
        RouteKind::TestPool => {
            require!(
                ctx.remaining_accounts.is_empty(),
                WeirError::AccountMismatch
            );
            require!(route_data.is_empty(), WeirError::RouteMismatch);
            execute_test_pool(&ctx, quoted_usdc_out, floor)?
        }
        RouteKind::Jupiter => execute_jupiter(&ctx, floor, &route_data)?,
    };

    let mandate = &mut ctx.accounts.mandate;
    mandate.status = MandateStatus::Exited;
    mandate.sell_price_usd = sell_price;
    mandate.exit_twap_usd = history.twap_usd;
    mandate.usdc_out = net;
    mandate.fee_usdc = fee;
    mandate.exit_time = now;

    emit!(ExitExecuted {
        mandate: mandate.key(),
        owner: mandate.owner,
        mint: mandate.token_mint,
        amount_in: mandate.amount,
        gross_usdc: gross,
        fee_usdc: fee,
        net_usdc: net,
        high_twap_usd: mandate.high_twap_usd,
        sell_price_usd: sell_price,
        twap_usd: history.twap_usd,
        depth_usd: history.depth_usd,
        trigger,
        timestamp: now,
    });
    Ok(())
}

fn execute_test_pool<'a>(
    ctx: &Context<'a, ExecuteExit<'a>>,
    quoted_usdc_out: u64,
    floor: u64,
) -> Result<(u64, u64, u64)> {
    require!(quoted_usdc_out > 0, WeirError::InvalidAmount);
    let config = &ctx.accounts.config;
    let fee = math::fee_on_gross(quoted_usdc_out, config.fee_bps)?;
    let net = quoted_usdc_out
        .checked_sub(fee)
        .ok_or(WeirError::MathOverflow)?;
    require!(net >= floor, WeirError::FloorNotMet);
    require!(
        quoted_usdc_out <= ctx.accounts.test_pool_usdc.amount,
        WeirError::PoolInsufficient
    );

    let amount = ctx.accounts.mandate.amount;
    let mandate_key = ctx.accounts.mandate.key();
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
                to: ctx.accounts.test_pool_token.to_account_info(),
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
                from: ctx.accounts.test_pool_usdc.to_account_info(),
                to: ctx.accounts.destination.to_account_info(),
                authority: config.to_account_info(),
            },
            &[config_seeds],
        ),
        net,
    )?;
    if fee > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.test_pool_usdc.to_account_info(),
                    to: ctx.accounts.treasury.to_account_info(),
                    authority: config.to_account_info(),
                },
                &[config_seeds],
            ),
            fee,
        )?;
    }
    Ok((quoted_usdc_out, fee, net))
}

fn execute_jupiter<'a>(
    ctx: &Context<'a, ExecuteExit<'a>>,
    floor: u64,
    route_data: &[u8],
) -> Result<(u64, u64, u64)> {
    require!(!route_data.is_empty(), WeirError::RouteMismatch);
    let remaining = ctx.remaining_accounts;
    require!(remaining.len() > 1, WeirError::AccountMismatch);
    let jupiter = &remaining[0];
    let config = &ctx.accounts.config;
    require_keys_eq!(
        jupiter.key(),
        ctx.accounts.token_config.jupiter_program,
        WeirError::RouteMismatch
    );

    let destination_before = ctx.accounts.destination.amount;
    let treasury_before = ctx.accounts.treasury.amount;
    let owner_before = ctx.accounts.owner_token.amount;

    let route_accounts = &remaining[1..];
    let authority_key = ctx.accounts.authority.key();
    let mut metas = Vec::with_capacity(route_accounts.len());
    for account in route_accounts {
        let is_signer = account.key() == authority_key;
        metas.push(AccountMeta {
            pubkey: account.key(),
            is_signer,
            is_writable: account.is_writable,
        });
    }
    let instruction = Instruction {
        program_id: jupiter.key(),
        accounts: metas,
        data: route_data.to_vec(),
    };
    let mandate_key = ctx.accounts.mandate.key();
    let seeds: &[&[u8]] = &[
        AUTHORITY_SEED,
        mandate_key.as_ref(),
        &[ctx.bumps.authority],
    ];
    invoke_signed(&instruction, route_accounts, &[seeds])?;

    let destination_after = read_token(
        &ctx.accounts.destination.to_account_info(),
        &config.usdc_mint,
        &ctx.accounts.destination.key(),
    )?;
    let treasury_after = read_token(
        &ctx.accounts.treasury.to_account_info(),
        &config.usdc_mint,
        &ctx.accounts.treasury.key(),
    )?;
    let net = destination_after
        .checked_sub(destination_before)
        .ok_or(WeirError::MathOverflow)?;
    let fee = treasury_after
        .checked_sub(treasury_before)
        .ok_or(WeirError::MathOverflow)?;
    let gross = net.checked_add(fee).ok_or(WeirError::MathOverflow)?;
    require!(gross > 0, WeirError::PriceInvalid);
    require!(net >= floor, WeirError::FloorNotMet);
    let expected_fee = math::fee_on_gross(gross, config.fee_bps)?;
    require_eq!(fee, expected_fee, WeirError::FeeMismatch);

    let owner_after = read_token(
        &ctx.accounts.owner_token.to_account_info(),
        &ctx.accounts.token_config.mint,
        &ctx.accounts.owner_token.key(),
    )?;
    require!(
        owner_before
            .checked_sub(owner_after)
            .ok_or(WeirError::MathOverflow)?
            == ctx.accounts.mandate.amount,
        WeirError::InvalidAmount
    );
    Ok((gross, fee, net))
}