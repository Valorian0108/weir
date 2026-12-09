use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::WeirError;
use crate::events::MandateSynced;
use crate::math;
use crate::state::{
    GlobalConfig, Mandate, MandateStatus, PriceHistory, TokenConfig,
};

#[derive(Accounts)]
pub struct SyncMandates<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = config.bump)]
    pub config: Account<'info, GlobalConfig>,
    #[account(
        seeds = [TOKEN_SEED, token_config.mint.as_ref()],
        bump = token_config.bump
    )]
    pub token_config: Account<'info, TokenConfig>,
    #[account(
        seeds = [HISTORY_SEED, token_config.mint.as_ref()],
        bump
    )]
    pub history: AccountLoader<'info, PriceHistory>,
}

pub fn handle_sync_mandates(ctx: Context<SyncMandates>) -> Result<()> {
    let config = &ctx.accounts.config;
    let token_config = &ctx.accounts.token_config;
    let history = ctx.accounts.history.load()?;
    let now = Clock::get()?.unix_timestamp;

    require!(!config.paused, WeirError::Paused);
    require!(history.twap_valid != 0, WeirError::HistoryNotReady);
    require!(
        now.saturating_sub(history.twap_at) <= token_config.max_price_age,
        WeirError::HistoryStale
    );
    require!(
        ctx.remaining_accounts.len() <= MAX_SYNC_BATCH,
        WeirError::TooManyMandates
    );

    for info in ctx.remaining_accounts {
        require!(info.is_writable, WeirError::AccountMismatch);
        require_keys_eq!(*info.owner, crate::ID, WeirError::AccountMismatch);
        let mut data = info.try_borrow_mut_data()?;
        let mut mandate = Mandate::try_deserialize(&mut &data[..])?;
        require_keys_eq!(
            mandate.token_mint,
            token_config.mint,
            WeirError::TokenConfigMismatch
        );
        require!(
            mandate.status == MandateStatus::Active,
            WeirError::MandateNotActive
        );
        require!(now <= mandate.expiry, WeirError::MandateExpired);

        if history.twap_usd > mandate.high_twap_usd {
            mandate.high_twap_usd = history.twap_usd;
            mandate.high_at = history.twap_at;
        }
        if history.depth_usd > mandate.high_depth_usd {
            mandate.high_depth_usd = history.depth_usd;
            mandate.depth_high_at = history.depth_at;
        }

        let sell_price = math::sell_price(mandate.high_twap_usd, mandate.stop_bps)?;
        mandate.sell_price_usd = sell_price;
        let depth_line = math::depth_line(mandate.high_depth_usd, mandate.liquidity_drop_bps)?;

        if history.twap_usd <= sell_price {
            if mandate.below_count == 0 {
                mandate.below_count = 1;
                mandate.first_below_at = now;
                mandate.last_below_at = now;
            } else if history.seq > mandate.last_sync_seq
                && now.saturating_sub(mandate.last_below_at) >= MIN_TRIGGER_GAP
            {
                mandate.below_count = 2;
                mandate.last_below_at = now;
            }
        } else {
            mandate.below_count = 0;
            mandate.first_below_at = 0;
            mandate.last_below_at = 0;
        }

        if history.depth_usd <= depth_line {
            if mandate.depth_below_count == 0 {
                mandate.depth_below_count = 1;
                mandate.first_depth_below_at = now;
                mandate.last_depth_below_at = now;
            } else if history.seq > mandate.last_sync_seq
                && now.saturating_sub(mandate.last_depth_below_at) >= MIN_TRIGGER_GAP
            {
                mandate.depth_below_count = 2;
                mandate.last_depth_below_at = now;
            }
        } else {
            mandate.depth_below_count = 0;
            mandate.first_depth_below_at = 0;
            mandate.last_depth_below_at = 0;
        }

        mandate.last_sync_at = now;
        mandate.last_sync_seq = history.seq;
        mandate.try_serialize(&mut &mut data[..])?;

        emit!(MandateSynced {
            mandate: info.key(),
            high_twap_usd: mandate.high_twap_usd,
            twap_usd: history.twap_usd,
            below_count: mandate.below_count,
            depth_below_count: mandate.depth_below_count,
            at: now,
        });
    }
    Ok(())
}