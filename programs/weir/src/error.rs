use anchor_lang::prelude::*;

#[error_code]
pub enum WeirError {
    #[msg("The config is invalid")]
    InvalidConfig,
    #[msg("The program is paused")]
    Paused,
    #[msg("The caller is not authorized")]
    Unauthorized,
    #[msg("The amount must be positive")]
    InvalidAmount,
    #[msg("The amount is above the configured cap")]
    AmountOverCap,
    #[msg("The basis points are invalid")]
    InvalidBps,
    #[msg("The expiry must be in the future")]
    InvalidExpiry,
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
    #[msg("The order id does not match")]
    MandateIdMismatch,
    #[msg("The order cannot be closed in this state")]
    MandateNotClosable,
    #[msg("Too many orders in one sync")]
    TooManyMandates,
    #[msg("The order has not expired yet")]
    NotExpired,
    #[msg("The price history is not ready")]
    HistoryNotReady,
    #[msg("The price history is stale")]
    HistoryStale,
    #[msg("The twap is invalid")]
    TwapInvalid,
    #[msg("The high is not set")]
    HighNotSet,
    #[msg("The trigger has not been reached")]
    TriggerNotReached,
    #[msg("The trigger needs two confirmations")]
    ConfirmationMissing,
    #[msg("The confirmations are too close together")]
    ConfirmationTooSoon,
    #[msg("The trigger selector is invalid")]
    TriggerInvalid,
    #[msg("The depth trigger has not been reached")]
    DepthTriggerNotReached,
    #[msg("The price is invalid")]
    PriceInvalid,
    #[msg("The price is stale")]
    PriceStale,
    #[msg("The price time is in the future")]
    PriceFuture,
    #[msg("The confidence is too wide")]
    ConfidenceTooWide,
    #[msg("The sources diverge too far")]
    DivergenceTooWide,
    #[msg("The source account is missing")]
    SourceMissing,
    #[msg("The source does not match the config")]
    SourceMismatch,
    #[msg("The feed id does not match")]
    FeedMismatch,
    #[msg("The account does not match the config")]
    AccountMismatch,
    #[msg("The pool does not match the config")]
    PoolMismatch,
    #[msg("The pool is too thin")]
    PoolTooThin,
    #[msg("The source adapter is not implemented yet")]
    AdapterNotImplemented,
    #[msg("The route adapter is not implemented yet")]
    RouteNotImplemented,
    #[msg("The route does not match the config")]
    RouteMismatch,
    #[msg("The sale would be below the net floor")]
    FloorNotMet,
    #[msg("The pool does not hold enough USDC")]
    PoolInsufficient,
    #[msg("The fee is above the cap")]
    FeeTooHigh,
    #[msg("The fee does not match the configured rate")]
    FeeMismatch,
    #[msg("The treasury does not match the config")]
    TreasuryMismatch,
    #[msg("The math overflowed")]
    MathOverflow,
    #[msg("The price exponent is out of range")]
    InvalidExponent,
    #[msg("The quote mint does not match")]
    QuoteMismatch,
    #[msg("The token config does not match the mint")]
    TokenConfigMismatch,
}