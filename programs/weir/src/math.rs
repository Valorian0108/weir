use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::WeirError;
use crate::state::Sample;

fn pow10(exp: u32) -> Option<u128> {
    10u128.checked_pow(exp)
}

/// Convert a token amount and a nine-decimal USD price into USDC base units.
pub fn usdc_out(
    amount: u64,
    price_usd: u64,
    token_decimals: u8,
    usdc_decimals: u8,
) -> Result<u64> {
    require!(price_usd > 0, WeirError::PriceInvalid);
    let product = (amount as u128)
        .checked_mul(price_usd as u128)
        .ok_or(WeirError::MathOverflow)?;
    let scale = token_decimals as u32 + PRICE_DECIMALS as u32;
    let numerator = product
        .checked_mul(pow10(usdc_decimals as u32).ok_or(WeirError::MathOverflow)?)
        .ok_or(WeirError::MathOverflow)?;
    let result = numerator
        .checked_div(pow10(scale).ok_or(WeirError::MathOverflow)?)
        .ok_or(WeirError::MathOverflow)?;
    u64::try_from(result).map_err(|_| error!(WeirError::MathOverflow))
}

pub fn floor_out(expected: u64, slippage_bps: u16) -> Result<u64> {
    require!(slippage_bps <= BPS_DENOMINATOR, WeirError::InvalidBps);
    expected
        .checked_mul((BPS_DENOMINATOR - slippage_bps) as u64)
        .ok_or(WeirError::MathOverflow)?
        .checked_div(BPS_DENOMINATOR as u64)
        .ok_or(WeirError::MathOverflow.into())
}

pub fn sell_price(high_usd: u64, stop_bps: u16) -> Result<u64> {
    require!(stop_bps <= BPS_DENOMINATOR, WeirError::InvalidBps);
    high_usd
        .checked_mul((BPS_DENOMINATOR - stop_bps) as u64)
        .ok_or(WeirError::MathOverflow)?
        .checked_div(BPS_DENOMINATOR as u64)
        .ok_or(WeirError::MathOverflow.into())
}

pub fn depth_line(high_depth_usd: u64, drop_bps: u16) -> Result<u64> {
    require!(drop_bps <= BPS_DENOMINATOR, WeirError::InvalidBps);
    high_depth_usd
        .checked_mul((BPS_DENOMINATOR - drop_bps) as u64)
        .ok_or(WeirError::MathOverflow)?
        .checked_div(BPS_DENOMINATOR as u64)
        .ok_or(WeirError::MathOverflow.into())
}

pub fn fee_on_gross(gross: u64, fee_bps: u16) -> Result<u64> {
    require!(fee_bps <= MAX_FEE_BPS, WeirError::FeeTooHigh);
    let fee = (gross as u128)
        .checked_mul(fee_bps as u128)
        .ok_or(WeirError::MathOverflow)?
        .checked_div(BPS_DENOMINATOR as u128)
        .ok_or(WeirError::MathOverflow)?;
    u64::try_from(fee).map_err(|_| error!(WeirError::MathOverflow))
}

/// The time weighted average of the samples in the window.
pub fn twap(samples: &[Sample], now: i64, window: i64) -> Option<u64> {
    if samples.is_empty() || window <= 0 {
        return None;
    }
    let start = now.saturating_sub(window);
    let mut total: u128 = 0;
    let mut weight: u128 = 0;
    for index in 0..samples.len() {
        let sample = samples[index];
        if sample.at < start || sample.at > now {
            continue;
        }
        let next = if index + 1 < samples.len() {
            samples[index + 1].at.min(now)
        } else {
            now
        };
        let dt = next.saturating_sub(sample.at);
        if dt <= 0 {
            continue;
        }
        total = total.checked_add((sample.spot_usd as u128).checked_mul(dt as u128)?)?;
        weight = weight.checked_add(dt as u128)?;
    }
    if weight == 0 {
        None
    } else {
        u64::try_from(total / weight).ok()
    }
}

pub fn window_count(samples: &[Sample], now: i64, window: i64) -> usize {
    let start = now.saturating_sub(window);
    samples
        .iter()
        .filter(|sample| sample.at >= start && sample.at <= now)
        .count()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(at: i64, price: u64) -> Sample {
        Sample {
            at,
            slot: 0,
            spot_usd: price,
            twap_usd: price,
            depth_usd: 0,
            source: 2,
            padding: [0; 7],
        }
    }

    #[test]
    fn wif_value() {
        assert_eq!(usdc_out(5_000_000_000, 123_600_000, 6, 6).unwrap(), 618_000_000);
    }

    #[test]
    fn bonk_value() {
        assert_eq!(usdc_out(1_000_000_000_000, 1_913, 5, 6).unwrap(), 19_130_000);
    }

    #[test]
    fn pepe_value() {
        assert_eq!(usdc_out(1_000_000_000_000, 3_704, 4, 6).unwrap(), 370_400_000);
    }

    #[test]
    fn sol_value() {
        assert_eq!(usdc_out(10_000_000_000, 59_206_786_970, 9, 6).unwrap(), 592_067_869);
    }

    #[test]
    fn sell_is_eighty_percent() {
        assert_eq!(sell_price(123_600_000, 2_000).unwrap(), 98_880_000);
    }

    #[test]
    fn floor_is_ninety_five_percent() {
        assert_eq!(floor_out(494_400_000, 500).unwrap(), 469_680_000);
    }

    #[test]
    fn fee_is_fifty_bps() {
        assert_eq!(fee_on_gross(494_400_000, 50).unwrap(), 2_472_000);
    }

    #[test]
    fn twap_averages_by_time() {
        let samples = [sample(0, 100), sample(30, 200), sample(60, 300)];
        assert_eq!(twap(&samples, 90, 300).unwrap(), 200);
    }

    #[test]
    fn twap_ignores_old_samples() {
        let samples = [sample(0, 100), sample(300, 200)];
        assert_eq!(twap(&samples, 330, 60).unwrap(), 200);
    }

    #[test]
    fn zero_price_refused() {
        assert!(usdc_out(1_000_000, 0, 6, 6).is_err());
    }
}