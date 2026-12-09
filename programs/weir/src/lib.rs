pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod math;
pub mod oracle;
pub mod state;
pub mod u256;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("FptVPSoCZAes8hqZxa7bjByth7NvPoXkQzeCSqViYR5H");

#[program]
pub mod weir {
    use super::*;

    pub fn initialize_global_config(
        ctx: Context<InitializeGlobalConfig>,
        treasury: Pubkey,
        fee_bps: u16,
    ) -> Result<()> {
        instructions::initialize_global_config::handle_initialize_global_config(
            ctx, treasury, fee_bps,
        )
    }

    pub fn initialize_token_config(
        ctx: Context<InitializeTokenConfig>,
        params: TokenParams,
    ) -> Result<()> {
        instructions::initialize_token_config::handle_initialize_token_config(ctx, params)
    }

    pub fn create_mandate(
        ctx: Context<CreateMandate>,
        amount: u64,
        stop_bps: u16,
        liquidity_drop_bps: u16,
        slippage_bps: u16,
        expiry: i64,
    ) -> Result<()> {
        instructions::create_mandate::handle_create_mandate(
            ctx,
            amount,
            stop_bps,
            liquidity_drop_bps,
            slippage_bps,
            expiry,
        )
    }

    pub fn observe_price(
        ctx: Context<ObservePrice>,
        scripted_price_usd: u64,
        scripted_depth_usd: u64,
    ) -> Result<()> {
        instructions::observe_price::handle_observe_price(
            ctx,
            scripted_price_usd,
            scripted_depth_usd,
        )
    }

    pub fn sync_mandates(ctx: Context<SyncMandates>) -> Result<()> {
        instructions::sync_mandates::handle_sync_mandates(ctx)
    }

    pub fn execute_exit<'a>(
        ctx: Context<'a, ExecuteExit<'a>>,
        mandate_id: u64,
        quoted_usdc_out: u64,
        trigger: u8,
        route_data: Vec<u8>,
    ) -> Result<()> {
        instructions::execute_exit::handle_execute_exit(
            ctx,
            mandate_id,
            quoted_usdc_out,
            trigger,
            route_data,
        )
    }

    pub fn revoke(ctx: Context<Revoke>) -> Result<()> {
        instructions::revoke::handle_revoke(ctx)
    }

    pub fn expire(ctx: Context<Expire>) -> Result<()> {
        instructions::expire::handle_expire(ctx)
    }

    pub fn close_mandate(ctx: Context<CloseMandate>) -> Result<()> {
        instructions::close_mandate::handle_close_mandate(ctx)
    }
}