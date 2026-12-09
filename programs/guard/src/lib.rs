pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("5cEnqoHFQU4FDKP5hUnqhAJDXFZ5SxW9qBYfFKBjRSqG");

#[program]
pub mod guard {
    use super::*;

    pub fn initialize_global_config(
        ctx: Context<InitializeGlobalConfig>,
        keeper: Pubkey,
    ) -> Result<()> {
        crate::instructions::initialize_global_config::handle_initialize_global_config(ctx, keeper)
    }

    pub fn initialize_token_config(
        ctx: Context<InitializeTokenConfig>,
        cap_usdc: u64,
        max_price_age: i64,
    ) -> Result<()> {
        crate::instructions::initialize_token_config::handle_initialize_token_config(
            ctx,
            cap_usdc,
            max_price_age,
        )
    }

    pub fn create_mandate(
        ctx: Context<CreateMandate>,
        amount: u64,
        stop_bps: u16,
        liquidity_drop_bps: u16,
        slippage_bps: u16,
        expiry: i64,
    ) -> Result<()> {
        crate::instructions::create_mandate::handle_create_mandate(
            ctx,
            amount,
            stop_bps,
            liquidity_drop_bps,
            slippage_bps,
            expiry,
        )
    }

    pub fn update_price(
        ctx: Context<UpdatePrice>,
        price: i64,
        exponent: i32,
        publish_time: i64,
    ) -> Result<()> {
        crate::instructions::update_price::handle_update_price(ctx, price, exponent, publish_time)
    }

    pub fn execute_exit(
        ctx: Context<ExecuteExit>,
        mandate_id: u64,
        quoted_usdc_out: u64,
        trigger_price: i64,
    ) -> Result<()> {
        crate::instructions::execute_exit::handle_execute_exit(
            ctx,
            mandate_id,
            quoted_usdc_out,
            trigger_price,
        )
    }

    pub fn revoke(ctx: Context<Revoke>) -> Result<()> {
        crate::instructions::revoke::handle_revoke(ctx)
    }

    pub fn close_mandate(ctx: Context<CloseMandate>) -> Result<()> {
        crate::instructions::close_mandate::handle_close_mandate(ctx)
    }
}