use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::error::WeirError;
use crate::events::TokenInitialized;
use crate::state::{
    CrossCheck, Fallback, GlobalConfig, PriceHistory, RouteKind, Source, TokenConfig, TokenParams,
};

#[derive(Accounts)]
pub struct InitializeTokenConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        seeds = [GLOBAL_SEED],
        bump = config.bump,
        has_one = admin
    )]
    pub config: Account<'info, GlobalConfig>,
    pub mint: Account<'info, Mint>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        init,
        payer = admin,
        space = 8 + TokenConfig::INIT_SPACE,
        seeds = [TOKEN_SEED, mint.key().as_ref()],
        bump
    )]
    pub token_config: Account<'info, TokenConfig>,
    #[account(
        init,
        payer = admin,
        space = 8 + std::mem::size_of::<PriceHistory>(),
        seeds = [HISTORY_SEED, mint.key().as_ref()],
        bump
    )]
    pub history: AccountLoader<'info, PriceHistory>,
    #[account(
        init,
        payer = admin,
        seeds = [POOL_TOKEN_SEED, mint.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = config
    )]
    pub test_pool_token: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = admin,
        seeds = [POOL_USDC_SEED, mint.key().as_ref()],
        bump,
        token::mint = usdc_mint,
        token::authority = config
    )]
    pub test_pool_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

fn validate_params(params: &TokenParams, usdc_mint: &Pubkey, usdc_decimals: u8) -> Result<()> {
    require!(params.cap_usdc > 0, WeirError::InvalidAmount);
    require!(
        params.max_price_age > 0 && params.max_price_age <= MAX_PRICE_AGE_LIMIT,
        WeirError::InvalidConfig
    );
    require!(
        params.max_conf_bps <= BPS_DENOMINATOR,
        WeirError::InvalidBps
    );
    require!(
        params.max_divergence_bps <= BPS_DENOMINATOR,
        WeirError::InvalidBps
    );
    require!(
        params.depth_floor_usd >= MIN_DEPTH_FLOOR_USD,
        WeirError::InvalidConfig
    );
    require!(
        params.twap_window > 0 && params.twap_window <= 3_600,
        WeirError::InvalidConfig
    );
    require!(
        params.min_samples >= 2 && params.min_samples as usize <= MAX_SAMPLES,
        WeirError::InvalidConfig
    );
    match params.primary {
        Source::Pyth => {
            require!(
                params.pyth_feed_id != [0u8; 32],
                WeirError::InvalidConfig
            );
            require_keys_neq!(
                params.pyth_account,
                Pubkey::default(),
                WeirError::InvalidConfig
            );
        }
        Source::Dex => {
            require_keys_neq!(params.pool, Pubkey::default(), WeirError::InvalidConfig);
        }
        Source::Scripted => {}
    }
    if params.fallback == Fallback::Dex {
        require_keys_neq!(params.pool, Pubkey::default(), WeirError::InvalidConfig);
    }
    if params.cross_check == CrossCheck::Pyth {
        require!(
            params.pyth_feed_id != [0u8; 32],
            WeirError::InvalidConfig
        );
    }
    if params.cross_check == CrossCheck::Dex {
        require_keys_neq!(params.pool, Pubkey::default(), WeirError::InvalidConfig);
    }
    if params.quote_mint == *usdc_mint {
        require_eq!(
            params.quote_decimals,
            usdc_decimals,
            WeirError::QuoteMismatch
        );
    }
    if params.route == RouteKind::Jupiter {
        require_keys_neq!(
            params.jupiter_program,
            Pubkey::default(),
            WeirError::InvalidConfig
        );
    }
    Ok(())
}

pub fn handle_initialize_token_config(
    ctx: Context<InitializeTokenConfig>,
    params: TokenParams,
) -> Result<()> {
    require_keys_eq!(
        ctx.accounts.usdc_mint.key(),
        ctx.accounts.config.usdc_mint,
        WeirError::WrongMint
    );
    require_keys_neq!(
        ctx.accounts.mint.key(),
        ctx.accounts.usdc_mint.key(),
        WeirError::InvalidConfig
    );
    validate_params(
        &params,
        &ctx.accounts.usdc_mint.key(),
        ctx.accounts.usdc_mint.decimals,
    )?;

    let token_config = &mut ctx.accounts.token_config;
    token_config.mint = ctx.accounts.mint.key();
    token_config.token_decimals = ctx.accounts.mint.decimals;
    token_config.primary = params.primary;
    token_config.fallback = params.fallback;
    token_config.cross_check = params.cross_check;
    token_config.pyth_feed_id = params.pyth_feed_id;
    token_config.pyth_account = params.pyth_account;
    token_config.pool = params.pool;
    token_config.pool_kind = params.pool_kind;
    token_config.quote_mint = params.quote_mint;
    token_config.quote_decimals = params.quote_decimals;
    token_config.max_price_age = params.max_price_age;
    token_config.max_conf_bps = params.max_conf_bps;
    token_config.max_divergence_bps = params.max_divergence_bps;
    token_config.depth_floor_usd = params.depth_floor_usd;
    token_config.twap_window = params.twap_window;
    token_config.min_samples = params.min_samples;
    token_config.cap_usdc = params.cap_usdc;
    token_config.route = params.route;
    token_config.jupiter_program = params.jupiter_program;
    token_config.test_pool_token = ctx.accounts.test_pool_token.key();
    token_config.test_pool_usdc = ctx.accounts.test_pool_usdc.key();
    token_config.bump = ctx.bumps.token_config;

    let mut history = ctx.accounts.history.load_init()?;
    history.mint = ctx.accounts.mint.key();
    history.head = 0;
    history.count = 0;
    history.seq = 0;
    history.twap_usd = 0;
    history.twap_at = 0;
    history.twap_valid = 0;
    history.depth_usd = 0;
    history.depth_at = 0;
    history.spot_usd = 0;
    history.spot_at = 0;
    history.bump = ctx.bumps.history;

    emit!(TokenInitialized {
        mint: token_config.mint,
        primary: token_config.primary,
        pool: token_config.pool,
        cap_usdc: token_config.cap_usdc,
    });
    Ok(())
}