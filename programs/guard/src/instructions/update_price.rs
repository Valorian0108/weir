use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::GuardError;
use crate::events::PriceUpdated;
use crate::state::{GlobalConfig, PriceAccount, TokenConfig};

#[derive(Accounts)]
pub struct UpdatePrice<'info> {
    pub keeper: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = config.bump)]
    pub config: Account<'info, GlobalConfig>,
    #[account(
        seeds = [TOKEN_SEED, token_config.mint.as_ref()],
        bump = token_config.bump
    )]
    pub token_config: Account<'info, TokenConfig>,
    #[account(
        mut,
        seeds = [PRICE_SEED, token_config.mint.as_ref()],
        bump = price.bump
    )]
    pub price: Account<'info, PriceAccount>,
}

pub fn handle_update_price(
    ctx: Context<UpdatePrice>,
    new_price: i64,
    exponent: i32,
    publish_time: i64,
) -> Result<()> {
    require_keys_eq!(
        ctx.accounts.keeper.key(),
        ctx.accounts.config.keeper,
        GuardError::Unauthorized
    );
    require_keys_eq!(
        ctx.accounts.price.mint,
        ctx.accounts.token_config.mint,
        GuardError::TokenConfigMismatch
    );
    require!(new_price > 0, GuardError::PriceInvalid);
    require!(
        exponent >= MIN_EXPONENT && exponent <= MAX_EXPONENT,
        GuardError::InvalidExponent
    );
    let now = Clock::get()?.unix_timestamp;
    require!(
        publish_time > 0 && publish_time <= now + MAX_ALLOWED_FUTURE,
        GuardError::PriceFuture
    );

    let price = &mut ctx.accounts.price;
    if price.price > 0 && price.exponent == exponent {
        let old = price.price as i128;
        let new = new_price as i128;
        require!(
            new <= old * PRICE_BAND_FACTOR && new * PRICE_BAND_FACTOR >= old,
            GuardError::PriceInvalid
        );
    }
    price.price = new_price;
    price.exponent = exponent;
    price.publish_time = publish_time;
    price.slot = Clock::get()?.slot;

    emit!(PriceUpdated {
        mint: price.mint,
        price: new_price,
        exponent,
        publish_time,
    });
    Ok(())
}