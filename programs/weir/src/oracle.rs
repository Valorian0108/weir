use anchor_lang::prelude::*;
use anchor_spl::token::spl_token;

use crate::constants::*;
use crate::error::WeirError;
use crate::state::PoolKind;
use crate::u256::U256;

pub const PYTH_RECEIVER: Pubkey = pubkey!("rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp");
pub const PYTH_PUSH_ORACLE: Pubkey = pubkey!("pyt2F414BA6dPttK6RddPZUdHfapoBN24GL5wbrPCou");
pub const PYTH_SHARD: u16 = 0;

pub const SOL_MINT: Pubkey = pubkey!("So11111111111111111111111111111111111111112");
pub const USDC_MINT: Pubkey = pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
pub const SOL_USDC_POOL: Pubkey = pubkey!("Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE");

pub const RAYDIUM_AMM_ID: Pubkey = pubkey!("675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8");
pub const ORCA_ID: Pubkey = pubkey!("whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc");
pub const CLMM_ID: Pubkey = pubkey!("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");

pub const SOL_FEED_ID: [u8; 32] = [
    0xef, 0x0d, 0x8b, 0x6f, 0xda, 0x2c, 0xeb, 0xa4, 0x1d, 0xa1, 0x5d, 0x40, 0x95, 0xd1, 0xda,
    0x39, 0x2a, 0x0d, 0x2f, 0x8e, 0xd0, 0xc6, 0xc7, 0xbc, 0x0f, 0x4c, 0xfa, 0xc8, 0xc2, 0x80,
    0xb5, 0x6d,
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PythError {
    Stale,
    Future,
    Confidence,
    Invalid,
    Mismatch,
}

impl PythError {
    pub fn into_weir(self) -> WeirError {
        match self {
            PythError::Stale => WeirError::PriceStale,
            PythError::Future => WeirError::PriceFuture,
            PythError::Confidence => WeirError::ConfidenceTooWide,
            PythError::Invalid => WeirError::PriceInvalid,
            PythError::Mismatch => WeirError::AccountMismatch,
        }
    }
}

impl From<PythError> for Error {
    fn from(value: PythError) -> Self {
        value.into_weir().into()
    }
}

#[derive(Clone, Copy, Debug)]
pub struct PythReading {
    pub price_usd: u64,
    pub publish_time: i64,
    pub conf_bps: u16,
}

#[derive(Clone, Copy, Debug)]
pub struct PoolReading {
    pub price_quote_per_token: u64,
    pub token_amount: u64,
    pub quote_amount: u64,
}

fn pubkey_at(data: &[u8], offset: usize) -> Pubkey {
    let mut bytes = [0u8; 32];
    bytes.copy_from_slice(&data[offset..offset + 32]);
    Pubkey::new_from_array(bytes)
}

fn match_vaults<'a, 'info>(
    a: &'a AccountInfo<'info>,
    b: &'a AccountInfo<'info>,
    key_a: &Pubkey,
    key_b: &Pubkey,
) -> Result<(&'a AccountInfo<'info>, &'a AccountInfo<'info>)> {
    if a.key() == *key_a && b.key() == *key_b {
        Ok((a, b))
    } else if a.key() == *key_b && b.key() == *key_a {
        Ok((b, a))
    } else {
        Err(WeirError::PoolMismatch.into())
    }
}

/// Read a Pro Compatible Pyth price account. The account must be the
/// shard 0 PDA of the feed under the pinned push oracle and owned by the
/// pinned receiver. Only a fully verified update is accepted.
pub fn read_pyth<'info>(
    account: &AccountInfo<'info>,
    feed_id: &[u8; 32],
    now: i64,
    max_age: i64,
    max_conf_bps: u16,
) -> std::result::Result<PythReading, PythError> {
    let shard = PYTH_SHARD.to_le_bytes();
    let (pda, _) = Pubkey::find_program_address(&[&shard, feed_id], &PYTH_PUSH_ORACLE);
    if account.key() != pda {
        return Err(PythError::Mismatch);
    }
    if account.owner != &PYTH_RECEIVER {
        return Err(PythError::Mismatch);
    }
    let data = account.try_borrow_data().map_err(|_| PythError::Mismatch)?;
    if data.len() < 133 {
        return Err(PythError::Invalid);
    }
    if data[40] != 1 {
        return Err(PythError::Mismatch);
    }
    if &data[41..73] != &feed_id[..] {
        return Err(PythError::Mismatch);
    }
    let price = i64::from_le_bytes(data[73..81].try_into().map_err(|_| PythError::Invalid)?);
    let conf = u64::from_le_bytes(data[81..89].try_into().map_err(|_| PythError::Invalid)?);
    let exponent = i32::from_le_bytes(data[89..93].try_into().map_err(|_| PythError::Invalid)?);
    let publish_time =
        i64::from_le_bytes(data[93..101].try_into().map_err(|_| PythError::Invalid)?);
    if price <= 0 {
        return Err(PythError::Invalid);
    }
    if publish_time > now + MAX_ALLOWED_FUTURE {
        return Err(PythError::Future);
    }
    if now.saturating_sub(publish_time) > max_age {
        return Err(PythError::Stale);
    }
    if !(-12..=0).contains(&exponent) {
        return Err(PythError::Invalid);
    }
    if (conf as u128) * 10_000 > (price as u128) * (max_conf_bps as u128) {
        return Err(PythError::Confidence);
    }
    let price_usd = normalize_price(price as u64, exponent)?;
    let conf_bps = ((conf as u128) * 10_000 / price as u128) as u16;
    Ok(PythReading {
        price_usd,
        publish_time,
        conf_bps,
    })
}

pub fn normalize_price(raw: u64, exponent: i32) -> std::result::Result<u64, PythError> {
    let shift = PRICE_DECIMALS as i32 + exponent;
    let value = if shift >= 0 {
        (raw as u128)
            .checked_mul(10u128.checked_pow(shift as u32).ok_or(PythError::Invalid)?)
            .ok_or(PythError::Invalid)?
    } else {
        (raw as u128) / 10u128.checked_pow((-shift) as u32).ok_or(PythError::Invalid)?
    };
    u64::try_from(value).map_err(|_| PythError::Invalid)
}

pub fn read_token<'info>(
    account: &AccountInfo<'info>,
    expected_mint: &Pubkey,
    expected_key: &Pubkey,
) -> Result<u64> {
    require_keys_eq!(account.key(), *expected_key, WeirError::PoolMismatch);
    let token_program_id = Pubkey::new_from_array(spl_token::ID.to_bytes());
    require_keys_eq!(*account.owner, token_program_id, WeirError::PoolMismatch);
    let data = account
        .try_borrow_data()
        .map_err(|_| WeirError::PoolMismatch)?;
    require!(data.len() >= 165, WeirError::PoolMismatch);
    let mint = pubkey_at(&data[..], 0);
    require_keys_eq!(mint, *expected_mint, WeirError::WrongMint);
    let amount = u64::from_le_bytes(
        data[64..72]
            .try_into()
            .map_err(|_| WeirError::PoolMismatch)?,
    );
    Ok(amount)
}

pub fn read_pool<'info>(
    pool: &AccountInfo<'info>,
    vault_token: &AccountInfo<'info>,
    vault_quote: &AccountInfo<'info>,
    token_mint: &Pubkey,
    quote_mint: &Pubkey,
    token_decimals: u8,
    quote_decimals: u8,
    kind: PoolKind,
) -> Result<PoolReading> {
    match kind {
        PoolKind::RaydiumAmmV4 => read_amm(
            pool,
            vault_token,
            vault_quote,
            token_mint,
            quote_mint,
            token_decimals,
            quote_decimals,
        ),
        PoolKind::OrcaWhirlpool => read_orca(
            pool,
            vault_token,
            vault_quote,
            token_mint,
            quote_mint,
            token_decimals,
            quote_decimals,
        ),
        PoolKind::RaydiumClmm => read_clmm(
            pool,
            vault_token,
            vault_quote,
            token_mint,
            quote_mint,
            token_decimals,
            quote_decimals,
        ),
    }
}

fn read_amm<'info>(
    pool: &AccountInfo<'info>,
    vault_0: &AccountInfo<'info>,
    vault_1: &AccountInfo<'info>,
    token_mint: &Pubkey,
    quote_mint: &Pubkey,
    token_decimals: u8,
    quote_decimals: u8,
) -> Result<PoolReading> {
    require_keys_eq!(*pool.owner, RAYDIUM_AMM_ID, WeirError::PoolMismatch);
    let data = pool
        .try_borrow_data()
        .map_err(|_| WeirError::PoolMismatch)?;
    require!(data.len() >= 464, WeirError::PoolMismatch);
    let status = u64::from_le_bytes(data[0..8].try_into().unwrap());
    require!(status == 6, WeirError::PoolMismatch);
    let coin_decimals = u64::from_le_bytes(data[32..40].try_into().unwrap());
    let pc_decimals = u64::from_le_bytes(data[40..48].try_into().unwrap());
    let base_mint = pubkey_at(&data[..], 400);
    let quote_pool_mint = pubkey_at(&data[..], 432);
    let token_is_base = base_mint == *token_mint && quote_pool_mint == *quote_mint;
    let token_is_quote = base_mint == *quote_mint && quote_pool_mint == *token_mint;
    require!(token_is_base || token_is_quote, WeirError::PoolMismatch);
    let (token_dec_pool, quote_dec_pool) = if token_is_base {
        (coin_decimals, pc_decimals)
    } else {
        (pc_decimals, coin_decimals)
    };
    require!(
        token_dec_pool == token_decimals as u64,
        WeirError::WrongMint
    );
    require!(
        quote_dec_pool == quote_decimals as u64,
        WeirError::QuoteMismatch
    );
    let base_key = pubkey_at(&data[..], 336);
    let quote_key = pubkey_at(&data[..], 368);
    let (base_vault, quote_vault) = match_vaults(vault_0, vault_1, &base_key, &quote_key)?;
    let base_amount = read_token(base_vault, &base_mint, &base_key)?;
    let quote_amount_raw = read_token(quote_vault, &quote_pool_mint, &quote_key)?;
    let (token_amount, quote_amount) = if token_is_base {
        (base_amount, quote_amount_raw)
    } else {
        (quote_amount_raw, base_amount)
    };
    let price = price_from_ratio(quote_amount, token_amount, token_decimals, quote_decimals)?;
    Ok(PoolReading {
        price_quote_per_token: price,
        token_amount,
        quote_amount,
    })
}

fn read_orca<'info>(
    pool: &AccountInfo<'info>,
    vault_0: &AccountInfo<'info>,
    vault_1: &AccountInfo<'info>,
    token_mint: &Pubkey,
    quote_mint: &Pubkey,
    token_decimals: u8,
    quote_decimals: u8,
) -> Result<PoolReading> {
    require_keys_eq!(*pool.owner, ORCA_ID, WeirError::PoolMismatch);
    let data = pool
        .try_borrow_data()
        .map_err(|_| WeirError::PoolMismatch)?;
    require!(data.len() >= 237, WeirError::PoolMismatch);
    let mint_a = pubkey_at(&data[..], 101);
    let vault_a_key = pubkey_at(&data[..], 133);
    let mint_b = pubkey_at(&data[..], 181);
    let vault_b_key = pubkey_at(&data[..], 213);
    let sqrt_price = u128::from_le_bytes(data[65..81].try_into().unwrap());
    let (vault_a, vault_b) = match_vaults(vault_0, vault_1, &vault_a_key, &vault_b_key)?;
    let token_is_a = *token_mint == mint_a && *quote_mint == mint_b;
    let token_is_b = *token_mint == mint_b && *quote_mint == mint_a;
    require!(token_is_a || token_is_b, WeirError::PoolMismatch);
    let (dec_a, dec_b) = if token_is_a {
        (token_decimals, quote_decimals)
    } else {
        (quote_decimals, token_decimals)
    };
    let price_a_in_b = sqrt_price_to_price(sqrt_price, dec_a, dec_b)?;
    let price = if token_is_a {
        price_a_in_b
    } else {
        inverse_price(price_a_in_b)?
    };
    let (token_vault, quote_vault, token_key, quote_key) = if token_is_a {
        (vault_a, vault_b, vault_a_key, vault_b_key)
    } else {
        (vault_b, vault_a, vault_b_key, vault_a_key)
    };
    let token_amount = read_token(token_vault, token_mint, &token_key)?;
    let quote_amount = read_token(quote_vault, quote_mint, &quote_key)?;
    Ok(PoolReading {
        price_quote_per_token: price,
        token_amount,
        quote_amount,
    })
}

fn read_clmm<'info>(
    pool: &AccountInfo<'info>,
    vault_0: &AccountInfo<'info>,
    vault_1: &AccountInfo<'info>,
    token_mint: &Pubkey,
    quote_mint: &Pubkey,
    token_decimals: u8,
    quote_decimals: u8,
) -> Result<PoolReading> {
    require_keys_eq!(*pool.owner, CLMM_ID, WeirError::PoolMismatch);
    let data = pool
        .try_borrow_data()
        .map_err(|_| WeirError::PoolMismatch)?;
    require!(data.len() >= 269, WeirError::PoolMismatch);
    let mint_0 = pubkey_at(&data[..], 73);
    let mint_1 = pubkey_at(&data[..], 105);
    let vault_0_key = pubkey_at(&data[..], 137);
    let vault_1_key = pubkey_at(&data[..], 169);
    let sqrt_price = u128::from_le_bytes(data[253..269].try_into().unwrap());
    let (vault_0, vault_1) = match_vaults(vault_0, vault_1, &vault_0_key, &vault_1_key)?;
    let dec_0 = data[233];
    let dec_1 = data[234];
    let token_is_0 = *token_mint == mint_0 && *quote_mint == mint_1;
    let token_is_1 = *token_mint == mint_1 && *quote_mint == mint_0;
    require!(token_is_0 || token_is_1, WeirError::PoolMismatch);
    let (dec_a, dec_b, token_dec_pool, quote_dec_pool) = if token_is_0 {
        (dec_0, dec_1, dec_0, dec_1)
    } else {
        (dec_1, dec_0, dec_1, dec_0)
    };
    require_eq!(token_dec_pool, token_decimals, WeirError::WrongMint);
    require_eq!(quote_dec_pool, quote_decimals, WeirError::QuoteMismatch);
    let price_a_in_b = sqrt_price_to_price(sqrt_price, dec_a, dec_b)?;
    let price = if token_is_0 {
        price_a_in_b
    } else {
        inverse_price(price_a_in_b)?
    };
    let (token_vault, quote_vault, token_key, quote_key) = if token_is_0 {
        (vault_0, vault_1, vault_0_key, vault_1_key)
    } else {
        (vault_1, vault_0, vault_1_key, vault_0_key)
    };
    let token_amount = read_token(token_vault, token_mint, &token_key)?;
    let quote_amount = read_token(quote_vault, quote_mint, &quote_key)?;
    Ok(PoolReading {
        price_quote_per_token: price,
        token_amount,
        quote_amount,
    })
}

/// The raw token B per token A price from a Q64.64 square root price,
/// scaled to nine decimals. U256 is required because the square of a
/// Q64.64 root overflows u128 for pools like SOL/BONK.
pub fn sqrt_price_to_price(sqrt_price: u128, dec_a: u8, dec_b: u8) -> Result<u64> {
    let sqrt = U256::from(sqrt_price);
    let square = sqrt.checked_mul(sqrt).ok_or(WeirError::MathOverflow)?;
    let raw_q64 = square >> 64;
    let scale = U256::from(10u64).pow(U256::from(18u64));
    let scaled = raw_q64
        .checked_mul(scale)
        .ok_or(WeirError::MathOverflow)?
        >> 64;
    let exp = dec_a as i32 - dec_b as i32;
    let nine = U256::from(10u64).pow(U256::from(9u64));
    let human = if exp >= 0 {
        scaled
            .checked_mul(U256::from(10u64).pow(U256::from(exp as u64)))
            .ok_or(WeirError::MathOverflow)?
            / nine
    } else {
        scaled / U256::from(10u64).pow(U256::from((9 - exp) as u64))
    };
    require!(
        human > U256::zero() && human <= U256::from(u64::MAX),
        WeirError::PriceInvalid
    );
    Ok(human.as_u64())
}

pub fn inverse_price(price_9: u64) -> Result<u64> {
    require!(price_9 > 0, WeirError::PriceInvalid);
    let value = 10u128.pow(18) / price_9 as u128;
    require!(
        value > 0 && value <= u64::MAX as u128,
        WeirError::PriceInvalid
    );
    Ok(value as u64)
}

fn price_from_ratio(
    quote_amount: u64,
    token_amount: u64,
    token_decimals: u8,
    quote_decimals: u8,
) -> Result<u64> {
    require!(
        quote_amount > 0 && token_amount > 0,
        WeirError::PoolTooThin
    );
    let exp = token_decimals as i32 + PRICE_DECIMALS as i32 - quote_decimals as i32;
    let numerator = if exp >= 0 {
        (quote_amount as u128)
            .checked_mul(10u128.checked_pow(exp as u32).ok_or(WeirError::MathOverflow)?)
            .ok_or(WeirError::MathOverflow)?
    } else {
        quote_amount as u128
    };
    let denominator = if exp >= 0 {
        token_amount as u128
    } else {
        (token_amount as u128)
            .checked_mul(10u128.checked_pow((-exp) as u32).ok_or(WeirError::MathOverflow)?)
            .ok_or(WeirError::MathOverflow)?
    };
    let value = numerator
        .checked_div(denominator)
        .ok_or(WeirError::MathOverflow)?;
    require!(value > 0, WeirError::PriceInvalid);
    u64::try_from(value).map_err(|_| error!(WeirError::MathOverflow))
}

pub fn mul_price(a: u64, b: u64) -> Result<u64> {
    let value = (a as u128)
        .checked_mul(b as u128)
        .ok_or(WeirError::MathOverflow)?
        / 10u128.pow(PRICE_DECIMALS as u32);
    require!(value > 0, WeirError::PriceInvalid);
    u64::try_from(value).map_err(|_| error!(WeirError::MathOverflow))
}

pub fn depth_usd(
    pool: &PoolReading,
    token_price_usd: u64,
    quote_price_usd: u64,
    token_decimals: u8,
    quote_decimals: u8,
) -> Result<u64> {
    let token_value = (pool.token_amount as u128)
        .checked_mul(token_price_usd as u128)
        .ok_or(WeirError::MathOverflow)?
        / 10u128.pow(token_decimals as u32);
    let quote_value = (pool.quote_amount as u128)
        .checked_mul(quote_price_usd as u128)
        .ok_or(WeirError::MathOverflow)?
        / 10u128.pow(quote_decimals as u32);
    let total = token_value
        .checked_add(quote_value)
        .ok_or(WeirError::MathOverflow)?;
    u64::try_from(total).map_err(|_| error!(WeirError::MathOverflow))
}

pub fn divergence_bps(pyth: u64, pool: u64) -> u16 {
    if pyth == 0 {
        return u16::MAX;
    }
    let diff = if pyth > pool { pyth - pool } else { pool - pyth };
    let bps = (diff as u128) * 10_000 / pyth as u128;
    u16::try_from(bps).unwrap_or(u16::MAX)
}
#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use serde_json::Value;
    use std::str::FromStr;

    const FIXTURE: &str = include_str!("../tests/fixtures/mainnet-accounts.json");

    fn fixture(name: &str) -> (Pubkey, Pubkey, Vec<u8>) {
        let root: Value = serde_json::from_str(FIXTURE).expect("fixture json");
        let account = &root["accounts"][name];
        let pubkey = Pubkey::from_str(account["pubkey"].as_str().unwrap()).unwrap();
        let owner = Pubkey::from_str(account["owner"].as_str().unwrap()).unwrap();
        let data = base64::engine::general_purpose::STANDARD
            .decode(account["data"].as_str().unwrap())
            .unwrap();
        (pubkey, owner, data)
    }

    fn with_account<R>(name: &str, f: impl FnOnce(&AccountInfo) -> R) -> R {
        let (key, owner, mut data) = fixture(name);
        let mut lamports = 10_000_000u64;
        let account = AccountInfo::new(
            &key,
            false,
            false,
            &mut lamports,
            &mut data,
            &owner,
            false,
        );
        f(&account)
    }

    #[test]
    fn normalizes_the_observed_prices() {
        assert_eq!(normalize_price(12_148_261, -8).unwrap(), 121_482_610);
        assert_eq!(
            normalize_price(5_920_678_697, -8).unwrap(),
            59_206_786_970
        );
        assert_eq!(normalize_price(19_131, -10).unwrap(), 1_913);
        assert_eq!(normalize_price(29_501, -10).unwrap(), 2_950);
    }

    #[test]
    fn reads_the_pyth_accounts() {
        with_account("pyth_wif", |account| {
            let feed = feed_of(account);
            let publish = publish_of(account);
            let reading = read_pyth(account, &feed, publish + 60, 600, 100).unwrap();
            assert_eq!(reading.price_usd, 121_454_470);
        });
        with_account("pyth_sol", |account| {
            let feed = feed_of(account);
            let publish = publish_of(account);
            let reading = read_pyth(account, &feed, publish + 60, 600, 100).unwrap();
            assert_eq!(reading.price_usd, 58_870_001_000);
        });
        with_account("pyth_bonk", |account| {
            let feed = feed_of(account);
            let publish = publish_of(account);
            let reading = read_pyth(account, &feed, publish + 60, 600, 100).unwrap();
            assert_eq!(reading.price_usd, 1_906);
        });
        with_account("pyth_pepe", |account| {
            let feed = feed_of(account);
            let publish = publish_of(account);
            let reading = read_pyth(account, &feed, publish + 60, 600, 100).unwrap();
            assert_eq!(reading.price_usd, 2_950);
        });
    }

    fn feed_of(account: &AccountInfo) -> [u8; 32] {
        let data = account.try_borrow_data().unwrap();
        let mut feed = [0u8; 32];
        feed.copy_from_slice(&data[41..73]);
        feed
    }

    fn publish_of(account: &AccountInfo) -> i64 {
        let data = account.try_borrow_data().unwrap();
        i64::from_le_bytes(data[93..101].try_into().unwrap())
    }

    fn pool_reading(
        pool_name: &str,
        vault_0_name: &str,
        vault_1_name: &str,
        token_name: &str,
        quote_name: &str,
        token_decimals: u8,
        quote_decimals: u8,
        kind: PoolKind,
    ) -> PoolReading {
        let (pool_key, pool_owner, mut pool_data) = fixture(pool_name);
        let (v0_key, v0_owner, mut v0_data) = fixture(vault_0_name);
        let (v1_key, v1_owner, mut v1_data) = fixture(vault_1_name);
        let token_mint = fixture(token_name).0;
        let quote_mint = fixture(quote_name).0;
        let mut l0 = 10_000_000u64;
        let mut l1 = 10_000_000u64;
        let mut l2 = 10_000_000u64;
        let pool = AccountInfo::new(
            &pool_key,
            false,
            false,
            &mut l0,
            &mut pool_data,
            &pool_owner,
            false,
        );
        let vault_0 = AccountInfo::new(
            &v0_key,
            false,
            false,
            &mut l1,
            &mut v0_data,
            &v0_owner,
            false,
        );
        let vault_1 = AccountInfo::new(
            &v1_key,
            false,
            false,
            &mut l2,
            &mut v1_data,
            &v1_owner,
            false,
        );
        read_pool(
            &pool,
            &vault_0,
            &vault_1,
            &token_mint,
            &quote_mint,
            token_decimals,
            quote_decimals,
            kind,
        )
        .unwrap()
    }

    #[test]
    fn reads_the_wif_amm() {
        let reading = pool_reading(
            "wif_pool",
            "wif_base_vault",
            "wif_quote_vault",
            "mint_wif",
            "mint_sol",
            6,
            9,
            PoolKind::RaydiumAmmV4,
        );
        assert!(
            reading.price_quote_per_token > 2_000_000
                && reading.price_quote_per_token < 2_200_000,
            "wif price {}",
            reading.price_quote_per_token
        );
        assert!(reading.token_amount > 0 && reading.quote_amount > 0);
    }

    #[test]
    fn reads_the_bonk_orca_with_the_token_on_side_b() {
        let reading = pool_reading(
            "bonk_pool",
            "bonk_vault_b",
            "bonk_vault_a",
            "mint_bonk",
            "mint_sol",
            5,
            9,
            PoolKind::OrcaWhirlpool,
        );
        assert!(
            reading.price_quote_per_token > 28 && reading.price_quote_per_token < 35,
            "bonk price {}",
            reading.price_quote_per_token
        );
        assert!(reading.token_amount > 0 && reading.quote_amount > 0);
    }

    #[test]
    fn reads_the_sol_orca() {
        let reading = pool_reading(
            "sol_pool",
            "sol_vault_a",
            "sol_vault_b",
            "mint_sol",
            "mint_usdc",
            9,
            6,
            PoolKind::OrcaWhirlpool,
        );
        assert!(
            reading.price_quote_per_token > 58_000_000_000
                && reading.price_quote_per_token < 60_000_000_000,
            "sol price {}",
            reading.price_quote_per_token
        );
    }

    #[test]
    fn reads_the_doge_and_pepe_clmm() {
        let doge = pool_reading(
            "doge_pool",
            "doge_vault_0",
            "doge_vault_1",
            "mint_doge",
            "mint_usdc",
            8,
            6,
            PoolKind::RaydiumClmm,
        );
        assert!(
            doge.price_quote_per_token > 45_000_000 && doge.price_quote_per_token < 50_000_000,
            "doge price {}",
            doge.price_quote_per_token
        );

        let pepe = pool_reading(
            "pepe_pool",
            "pepe_vault_0",
            "pepe_vault_1",
            "mint_pepe",
            "mint_sol",
            4,
            9,
            PoolKind::RaydiumClmm,
        );
        assert!(
            pepe.price_quote_per_token > 55 && pepe.price_quote_per_token < 70,
            "pepe price {}",
            pepe.price_quote_per_token
        );
    }

    #[test]
    fn sqrt_price_math_is_scaled_to_nine_decimals() {
        assert_eq!(sqrt_price_to_price(1u128 << 64, 6, 6).unwrap(), 1_000_000_000);
        assert_eq!(sqrt_price_to_price(1u128 << 63, 6, 6).unwrap(), 250_000_000);
        assert_eq!(inverse_price(31_000_000_000_000_000).unwrap(), 32);
        assert_eq!(price_from_ratio(100, 1_000, 6, 6).unwrap(), 100_000_000);
    }

    #[test]
    fn depth_and_divergence_are_bounded() {
        let pool = PoolReading {
            price_quote_per_token: 0,
            token_amount: 1_000_000_000,
            quote_amount: 2_000_000_000,
        };
        assert_eq!(depth_usd(&pool, 2_000_000_000, 1_000_000_000, 6, 6).unwrap(), 4_000_000_000_000);
        assert_eq!(mul_price(2_000_000, 59_000_000_000).unwrap(), 118_000_000);
        assert_eq!(divergence_bps(100, 103), 300);
        assert_eq!(divergence_bps(103, 100), 291);
    }
}
