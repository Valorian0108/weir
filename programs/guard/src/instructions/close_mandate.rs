use anchor_lang::prelude::*;

use crate::constants::MANDATE_SEED;
use crate::error::GuardError;
use crate::events::MandateClosed;
use crate::state::{Mandate, MandateStatus};

#[derive(Accounts)]
pub struct CloseMandate<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        mut,
        close = owner,
        seeds = [MANDATE_SEED, owner.key().as_ref(), mandate.token_mint.as_ref()],
        bump = mandate.bump,
        has_one = owner
    )]
    pub mandate: Account<'info, Mandate>,
}

pub fn handle_close_mandate(ctx: Context<CloseMandate>) -> Result<()> {
    let mandate = &ctx.accounts.mandate;
    require!(
        matches!(
            mandate.status,
            MandateStatus::Exited | MandateStatus::Revoked
        ),
        GuardError::MandateNotClosable
    );
    emit!(MandateClosed {
        mandate: mandate.key(),
        owner: mandate.owner,
        mint: mandate.token_mint,
    });
    Ok(())
}