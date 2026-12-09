use anchor_lang::prelude::*;

use crate::constants::{MAX_EXPONENT, MIN_EXPONENT};
use crate::error::GuardError;

fn pow10(exp: u32) -> Option<u128> {
    10u128.checked_pow(exp)
}

pub fn usdc_out(
    amount: u64,
    price: i64,
    exponent: i32,
    token_decimals: u8,
    usdc_decimals: u8,
) -> Result<u64> {
    require!(price > 0, GuardError::PriceInvalid);
    require!(
        exponent >= MIN_EXPONENT && exponent <= MAX_EXPONENT,
        GuardError::InvalidExponent
    );
    let product = (amount as u128)
        .checked_mul(price as u128)
        .ok_or(GuardError::MathOverflow)?;
    let scale = token_decimals as i32 - exponent;
    let usdc_dec = usdc_decimals as i32;
    let result = if usdc_dec >= scale {
        product
            .checked_mul(pow10((usdc_dec - scale) as u32).ok_or(GuardError::MathOverflow)?)
            .ok_or(GuardError::MathOverflow)?
    } else {
        product
            .checked_div(pow10((scale - usdc_dec) as u32).ok_or(GuardError::MathOverflow)?)
            .ok_or(GuardError::MathOverflow)?
    };
    u64::try_from(result).map_err(|_| error!(GuardError::MathOverflow))
}

pub fn floor_out(expected: u64, slippage_bps: u16) -> Result<u64> {
    require!(
        slippage_bps <= crate::constants::BPS_DENOMINATOR,
        GuardError::InvalidBps
    );
    expected
        .checked_mul((crate::constants::BPS_DENOMINATOR - slippage_bps) as u64)
        .ok_or(GuardError::MathOverflow)?
        .checked_div(crate::constants::BPS_DENOMINATOR as u64)
        .ok_or(GuardError::MathOverflow.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wif_six_decimals() {
        // 5,000 WIF at $0.1236 is 618 USDC.
        assert_eq!(
            usdc_out(5_000_000_000, 12_360_000, -8, 6, 6).unwrap(),
            618_000_000
        );
    }

    #[test]
    fn pepe_four_decimals() {
        // 100,000,000 PEPE at $0.00000368 is 368 USDC.
        assert_eq!(
            usdc_out(1_000_000_000_000, 368, -8, 4, 6).unwrap(),
            368_000_000
        );
    }

    #[test]
    fn pepe_test_mint_six_decimals() {
        assert_eq!(
            usdc_out(100_000_000_000_000, 368, -8, 6, 6).unwrap(),
            368_000_000
        );
    }

    #[test]
    fn sol_nine_decimals() {
        // 10 SOL at $60.28 is 602.80 USDC.
        assert_eq!(
            usdc_out(10_000_000_000, 6_028_000_000, -8, 9, 6).unwrap(),
            602_800_000
        );
    }

    #[test]
    fn bonk_five_decimals() {
        // 10,000,000 BONK at $0.000001924 is 19.24 USDC.
        assert_eq!(
            usdc_out(1_000_000_000_000, 192_400, -11, 5, 6).unwrap(),
            19_240_000
        );
    }

    #[test]
    fn doge_eight_decimals() {
        // 1,000 DOGE at $0.0494 is 49.40 USDC.
        assert_eq!(
            usdc_out(100_000_000_000, 4_940_000, -8, 8, 6).unwrap(),
            49_400_000
        );
    }

    #[test]
    fn floor_is_ninety_five_percent() {
        assert_eq!(floor_out(618_000_000, 500).unwrap(), 587_100_000);
    }

    #[test]
    fn zero_price_refused() {
        assert!(usdc_out(1_000_000, 0, -8, 6, 6).is_err());
    }
}