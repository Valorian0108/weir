use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::*;
use crate::error::GuardError;
use crate::events::TokenInitialized;
use crate::state::{GlobalConfig, PriceAccount, TokenConfig};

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
        space = 8 + PriceAccount::INIT_SPACE,
        seeds = [PRICE_SEED, mint.key().as_ref()],
        bump
    )]
    pub price: Account<'info, PriceAccount>,
    #[account(
        init,
        payer = admin,
        seeds = [POOL_TOKEN_SEED, mint.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = config
    )]
    pub pool_token: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = admin,
        seeds = [POOL_USDC_SEED, mint.key().as_ref()],
        bump,
        token::mint = usdc_mint,
        token::authority = config
    )]
    pub pool_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_token_config(
    ctx: Context<InitializeTokenConfig>,
    cap_usdc: u64,
    max_price_age: i64,
) -> Result<()> {
    require!(cap_usdc > 0, GuardError::InvalidAmount);
    require!(
        max_price_age > 0 && max_price_age <= MAX_PRICE_AGE_LIMIT,
        GuardError::InvalidConfig
    );
    require_keys_eq!(
        ctx.accounts.usdc_mint.key(),
        ctx.accounts.config.usdc_mint,
        GuardError::WrongMint
    );
    require_keys_neq!(
        ctx.accounts.mint.key(),
        ctx.accounts.usdc_mint.key(),
        GuardError::InvalidConfig
    );

    let token_config = &mut ctx.accounts.token_config;
    token_config.mint = ctx.accounts.mint.key();
    token_config.pool_token = ctx.accounts.pool_token.key();
    token_config.pool_usdc = ctx.accounts.pool_usdc.key();
    token_config.price_account = ctx.accounts.price.key();
    token_config.token_decimals = ctx.accounts.mint.decimals;
    token_config.cap_usdc = cap_usdc;
    token_config.max_price_age = max_price_age;
    token_config.bump = ctx.bumps.token_config;

    let price = &mut ctx.accounts.price;
    price.mint = ctx.accounts.mint.key();
    price.price = 0;
    price.exponent = 0;
    price.publish_time = 0;
    price.slot = 0;
    price.bump = ctx.bumps.price;

    emit!(TokenInitialized {
        mint: token_config.mint,
        pool_token: token_config.pool_token,
        pool_usdc: token_config.pool_usdc,
        price_account: token_config.price_account,
        cap_usdc,
    });
    Ok(())
}