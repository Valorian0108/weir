use anchor_lang::prelude::*;

#[error_code]
pub enum VaultError {
    #[msg("The config is invalid")]
    InvalidConfig,
    #[msg("The amount must be positive and within the token balance")]
    InvalidAmount,
    #[msg("The amount is above the configured cap")]
    AmountOverCap,
    #[msg("The token is not the configured token")]
    WrongMint,
    #[msg("The token account is not owned by the owner")]
    WrongTokenOwner,
    #[msg("The token account is not the one bound to the mandate")]
    WrongTokenAccount,
    #[msg("The destination is not the owner's USDC account")]
    WrongDestination,
    #[msg("The delegate is missing or is not the authority PDA")]
    DelegateMissing,
    #[msg("The delegated amount is below the mandate")]
    DelegateAmountTooLow,
    #[msg("The mandate is not active")]
    MandateNotActive,
    #[msg("The mandate has expired")]
    MandateExpired,
    #[msg("The caller is not authorized")]
    Unauthorized,
    #[msg("The slippage floor was not met")]
    SlippageExceeded,
    #[msg("The math overflowed")]
    MathOverflow,
    #[msg("The expiry must be in the future")]
    InvalidExpiry,
    #[msg("The basis points are invalid")]
    InvalidBps,
    #[msg("The pool account is invalid")]
    InvalidPool,
}