pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("DabC6gdyG8uQokigNeu9DrdwPUxENJryQBwqN8UTzdbp");

#[program]
pub mod vault {
    use super::*;

    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        token_mint: Pubkey,
        usdc_mint: Pubkey,
        pool_token: Pubkey,
        pool_usdc: Pubkey,
        keeper: Pubkey,
        cap_amount: u64,
        mock_rate_numerator: u64,
        mock_rate_denominator: u64,
    ) -> Result<()> {
        crate::instructions::initialize_config::handle_initialize_config(
            ctx,
            token_mint,
            usdc_mint,
            pool_token,
            pool_usdc,
            keeper,
            cap_amount,
            mock_rate_numerator,
            mock_rate_denominator,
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

    pub fn execute_exit(ctx: Context<ExecuteExit>, min_out: u64) -> Result<()> {
        crate::instructions::execute_exit::handle_execute_exit(ctx, min_out)
    }

    pub fn revoke(ctx: Context<Revoke>) -> Result<()> {
        crate::instructions::revoke::handle_revoke(ctx)
    }
}