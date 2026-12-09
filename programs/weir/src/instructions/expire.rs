use anchor_lang::prelude::*;

use crate::constants::MANDATE_SEED;
use crate::error::WeirError;
use crate::events::Expired;
use crate::state::{Mandate, MandateStatus};

#[derive(Accounts)]
pub struct Expire<'info> {
    #[account(mut)]
    pub caller: Signer<'info>,
    #[account(
        mut,
        seeds = [MANDATE_SEED, mandate.owner.as_ref(), mandate.token_mint.as_ref()],
        bump = mandate.bump
    )]
    pub mandate: Account<'info, Mandate>,
}

pub fn handle_expire(ctx: Context<Expire>) -> Result<()> {
    let mandate = &mut ctx.accounts.mandate;
    require!(
        mandate.status == MandateStatus::Active,
        WeirError::MandateNotActive
    );
    let now = Clock::get()?.unix_timestamp;
    require!(now > mandate.expiry, WeirError::NotExpired);
    mandate.status = MandateStatus::Expired;
    emit!(Expired {
        mandate: mandate.key(),
        owner: mandate.owner,
        mint: mandate.token_mint,
        timestamp: now,
    });
    Ok(())
}