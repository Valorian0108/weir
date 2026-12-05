use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::VaultError,
    state::{Mandate, MandateStatus},
};

#[derive(Accounts)]
pub struct Revoke<'info> {
    #[account(
        mut,
        seeds = [MANDATE_SEED, owner.key().as_ref(), mandate.token_mint.as_ref()],
        bump = mandate.bump,
        has_one = owner
    )]
    pub mandate: Account<'info, Mandate>,
    pub owner: Signer<'info>,
}

pub fn handle_revoke(ctx: Context<Revoke>) -> Result<()> {
    let mandate = &mut ctx.accounts.mandate;
    require!(
        mandate.status == MandateStatus::Active,
        VaultError::MandateNotActive
    );
    mandate.status = MandateStatus::Revoked;
    Ok(())
}