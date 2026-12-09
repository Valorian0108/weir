use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount};

use crate::constants::MANDATE_SEED;
use crate::error::GuardError;
use crate::events::Revoked;
use crate::state::{Mandate, MandateStatus};

#[derive(Accounts)]
pub struct Revoke<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [MANDATE_SEED, owner.key().as_ref(), mandate.token_mint.as_ref()],
        bump = mandate.bump,
        has_one = owner
    )]
    pub mandate: Account<'info, Mandate>,
    #[account(mut)]
    pub owner_token: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_revoke(ctx: Context<Revoke>) -> Result<()> {
    let mandate = &mut ctx.accounts.mandate;
    require!(
        mandate.status == MandateStatus::Active,
        GuardError::MandateNotActive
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
        mandate.token_mint,
        GuardError::WrongMint
    );
    token::revoke(CpiContext::new(
        ctx.accounts.token_program.key(),
        token::Revoke {
            source: ctx.accounts.owner_token.to_account_info(),
            authority: ctx.accounts.owner.to_account_info(),
        },
    ))?;
    mandate.status = MandateStatus::Revoked;
    emit!(Revoked {
        mandate: mandate.key(),
        owner: mandate.owner,
        mint: mandate.token_mint,
        timestamp: Clock::get()?.unix_timestamp,
    });
    Ok(())
}