use anchor_lang::prelude::*;

#[error_code]
pub enum GuardError {
    #[msg("The config is invalid")]
    InvalidConfig,
    #[msg("The amount must be positive and within the token balance")]
    InvalidAmount,
    #[msg("The amount is above the configured cap")]
    AmountOverCap,
    #[msg("The token is not the one bound to the config")]
    WrongMint,
    #[msg("The token account is not owned by the order owner")]
    WrongTokenOwner,
    #[msg("The token account is not the one bound to the order")]
    WrongTokenAccount,
    #[msg("The destination is not the owner's USDC account")]
    WrongDestination,
    #[msg("The delegate is missing or is not the order authority")]
    DelegateMissing,
    #[msg("The delegated amount is below the order amount")]
    DelegateAmountTooLow,
    #[msg("The order is not active")]
    MandateNotActive,
    #[msg("The order has expired")]
    MandateExpired,
    #[msg("The caller is not authorized")]
    Unauthorized,
    #[msg("The sale would be below the price floor")]
    SlippageExceeded,
    #[msg("The math overflowed")]
    MathOverflow,
    #[msg("The expiry must be in the future")]
    InvalidExpiry,
    #[msg("The basis points are invalid")]
    InvalidBps,
    #[msg("The pool account is invalid")]
    InvalidPool,
    #[msg("The price is stale")]
    PriceStale,
    #[msg("The price time is in the future")]
    PriceFuture,
    #[msg("The price is invalid")]
    PriceInvalid,
    #[msg("The order cannot be closed in this state")]
    MandateNotClosable,
    #[msg("The order id does not match")]
    MandateIdMismatch,
    #[msg("The pool does not hold enough USDC")]
    PoolInsufficient,
    #[msg("The token config does not match the mint")]
    TokenConfigMismatch,
    #[msg("The price exponent is out of range")]
    InvalidExponent,
    #[msg("The trigger price is invalid")]
    TriggerInvalid,
    #[msg("The price is above the trigger")]
    TriggerNotReached,
}