use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount};

use crate::constants::MANDATE_SEED;
use crate::error::WeirError;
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
    #[account(mut)]
    pub owner_token: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_close_mandate(ctx: Context<CloseMandate>) -> Result<()> {
    let mandate = &ctx.accounts.mandate;
    require!(
        matches!(
            mandate.status,
            MandateStatus::Exited | MandateStatus::Revoked | MandateStatus::Expired
        ),
        WeirError::MandateNotClosable
    );
    require_keys_eq!(
        ctx.accounts.owner_token.key(),
        mandate.owner_token,
        WeirError::WrongTokenAccount
    );
    require_keys_eq!(
        ctx.accounts.owner_token.owner,
        mandate.owner,
        WeirError::WrongTokenOwner
    );
    require_keys_eq!(
        ctx.accounts.owner_token.mint,
        mandate.token_mint,
        WeirError::WrongMint
    );
    if ctx.accounts.owner_token.delegate.is_some() {
        token::revoke(CpiContext::new(
            ctx.accounts.token_program.key(),
            token::Revoke {
                source: ctx.accounts.owner_token.to_account_info(),
                authority: ctx.accounts.owner.to_account_info(),
            },
        ))?;
    }
    emit!(MandateClosed {
        mandate: mandate.key(),
        owner: mandate.owner,
        mint: mandate.token_mint,
    });
    Ok(())
}