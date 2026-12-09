use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::WeirError;
use crate::events::PriceObserved;
use crate::math;
use crate::oracle::{
    depth_usd, divergence_bps, mul_price, read_pool, read_pyth, PythError, SOL_FEED_ID, SOL_MINT,
    SOL_USDC_POOL, USDC_MINT,
};
use crate::state::{
    CrossCheck, Fallback, GlobalConfig, PoolKind, PriceHistory, Sample, Source, TokenConfig,
};

#[derive(Accounts)]
pub struct ObservePrice<'info> {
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
        mut,
        seeds = [HISTORY_SEED, token_config.mint.as_ref()],
        bump
    )]
    pub history: AccountLoader<'info, PriceHistory>,
}

pub fn handle_observe_price(
    ctx: Context<ObservePrice>,
    scripted_price_usd: u64,
    scripted_depth_usd: u64,
) -> Result<()> {
    let config = &ctx.accounts.config;
    let token_config = &ctx.accounts.token_config;
    let mut history = ctx.accounts.history.load_mut()?;
    require!(!config.paused, WeirError::Paused);
    require_keys_eq!(
        history.mint,
        token_config.mint,
        WeirError::TokenConfigMismatch
    );

    let clock = Clock::get()?;
    let now = clock.unix_timestamp;
    let slot = clock.slot;

    let (price_usd, depth_value, source) = match token_config.primary {
        Source::Scripted => {
            require_keys_eq!(
                ctx.accounts.payer.key(),
                config.admin,
                WeirError::Unauthorized
            );
            require!(scripted_price_usd > 0, WeirError::PriceInvalid);
            require!(
                scripted_depth_usd >= token_config.depth_floor_usd,
                WeirError::PoolTooThin
            );
            (scripted_price_usd, scripted_depth_usd, Source::Scripted)
        }
        Source::Pyth => observe_pyth(ctx.remaining_accounts, token_config, now)?,
        Source::Dex => observe_dex(ctx.remaining_accounts, token_config, now)?,
    };
    require!(
        depth_value >= token_config.depth_floor_usd,
        WeirError::PoolTooThin
    );

    if history.count > 0 {
        let last_index = (history.head as usize + MAX_SAMPLES - 1) % MAX_SAMPLES;
        let last_at = history.samples[last_index].at;
        require!(now >= last_at, WeirError::PriceFuture);
        if now.saturating_sub(last_at) > MAX_SAMPLE_GAP {
            history.head = 0;
            history.count = 0;
        }
    }

    let count = history.count as usize;
    let head = history.head as usize;
    let mut ordered = [Sample::default(); MAX_SAMPLES];
    let mut n = 0usize;
    let keep = if count == MAX_SAMPLES {
        MAX_SAMPLES - 1
    } else {
        count
    };
    let start = if count == MAX_SAMPLES {
        (head + 1) % MAX_SAMPLES
    } else {
        (head + MAX_SAMPLES - count) % MAX_SAMPLES
    };
    for index in 0..keep {
        ordered[n] = history.samples[(start + index) % MAX_SAMPLES];
        n += 1;
    }

    let window = token_config.twap_window as i64;
    let twap_usd = math::twap(&ordered[..n], now, window).unwrap_or(price_usd);
    let in_window = math::window_count(&ordered[..n], now, window) + 1;
    let valid = in_window >= token_config.min_samples as usize;

    let new_sample = Sample {
        at: now,
        slot,
        spot_usd: price_usd,
        twap_usd,
        depth_usd: depth_value,
        source: source as u8,
        padding: [0; 7],
    };

    history.samples[head] = new_sample;
    history.head = ((head + 1) % MAX_SAMPLES) as u8;
    history.count = if count < MAX_SAMPLES {
        (count + 1) as u8
    } else {
        MAX_SAMPLES as u8
    };
    history.seq = history.seq.saturating_add(1);
    history.twap_usd = twap_usd;
    history.twap_at = now;
    history.twap_valid = if valid { 1 } else { 0 };
    history.depth_usd = depth_value;
    history.depth_at = now;
    history.spot_usd = price_usd;
    history.spot_at = now;

    emit!(PriceObserved {
        mint: token_config.mint,
        spot_usd: price_usd,
        twap_usd,
        depth_usd: depth_value,
        source,
        at: now,
        seq: history.seq,
    });
    Ok(())
}

fn observe_pyth(
    accounts: &[AccountInfo],
    token_config: &TokenConfig,
    now: i64,
) -> Result<(u64, u64, Source)> {
    let is_sol_quote = token_config.quote_mint == SOL_MINT;
    let expected = if is_sol_quote { 8 } else { 4 };
    require!(accounts.len() == expected, WeirError::AccountMismatch);
    require_keys_eq!(
        accounts[0].key(),
        token_config.pyth_account,
        WeirError::AccountMismatch
    );
    require_keys_eq!(
        accounts[1].key(),
        token_config.pool,
        WeirError::PoolMismatch
    );
    let pyth = read_pyth(
        &accounts[0],
        &token_config.pyth_feed_id,
        now,
        token_config.max_price_age,
        token_config.max_conf_bps,
    );
    let pool = read_pool(
        &accounts[1],
        &accounts[2],
        &accounts[3],
        &token_config.mint,
        &token_config.quote_mint,
        token_config.token_decimals,
        token_config.quote_decimals,
        token_config.pool_kind,
    )?;
    let quote_price = if is_sol_quote {
        read_sol_quote(&accounts[4..8], token_config, now)?
    } else {
        1_000_000_000
    };
    let pool_price_usd = mul_price(pool.price_quote_per_token, quote_price)?;
    let (price_usd, source) = match pyth {
        Ok(reading) => {
            if token_config.cross_check == CrossCheck::Dex {
                require!(
                    divergence_bps(reading.price_usd, pool_price_usd)
                        <= token_config.max_divergence_bps,
                    WeirError::DivergenceTooWide
                );
            }
            (reading.price_usd, Source::Pyth)
        }
        Err(PythError::Stale | PythError::Future | PythError::Confidence)
            if token_config.fallback == Fallback::Dex =>
        {
            (pool_price_usd, Source::Dex)
        }
        Err(error) => return Err(error.into()),
    };
    let depth = depth_usd(
        &pool,
        price_usd,
        quote_price,
        token_config.token_decimals,
        token_config.quote_decimals,
    )?;
    Ok((price_usd, depth, source))
}

fn observe_dex(
    accounts: &[AccountInfo],
    token_config: &TokenConfig,
    now: i64,
) -> Result<(u64, u64, Source)> {
    let is_sol_quote = token_config.quote_mint == SOL_MINT;
    let cross_pyth = token_config.cross_check == CrossCheck::Pyth;
    let expected = 3 + if is_sol_quote { 4 } else { 0 } + if cross_pyth { 1 } else { 0 };
    require!(accounts.len() == expected, WeirError::AccountMismatch);
    require_keys_eq!(
        accounts[0].key(),
        token_config.pool,
        WeirError::PoolMismatch
    );
    let pool = read_pool(
        &accounts[0],
        &accounts[1],
        &accounts[2],
        &token_config.mint,
        &token_config.quote_mint,
        token_config.token_decimals,
        token_config.quote_decimals,
        token_config.pool_kind,
    )?;
    let quote_price = if is_sol_quote {
        read_sol_quote(&accounts[3..7], token_config, now)?
    } else {
        1_000_000_000
    };
    let price_usd = mul_price(pool.price_quote_per_token, quote_price)?;
    if cross_pyth {
        let index = if is_sol_quote { 7 } else { 3 };
        let pyth = read_pyth(
            &accounts[index],
            &token_config.pyth_feed_id,
            now,
            token_config.max_price_age,
            token_config.max_conf_bps,
        );
        match pyth {
            Ok(reading) => require!(
                divergence_bps(reading.price_usd, price_usd)
                    <= token_config.max_divergence_bps,
                WeirError::DivergenceTooWide
            ),
            Err(PythError::Stale | PythError::Future | PythError::Confidence) => {}
            Err(error) => return Err(error.into()),
        }
    }
    let depth = depth_usd(
        &pool,
        price_usd,
        quote_price,
        token_config.token_decimals,
        token_config.quote_decimals,
    )?;
    Ok((price_usd, depth, Source::Dex))
}

fn read_sol_quote(
    accounts: &[AccountInfo],
    token_config: &TokenConfig,
    now: i64,
) -> Result<u64> {
    require!(accounts.len() == 4, WeirError::AccountMismatch);
    require_keys_eq!(
        accounts[1].key(),
        SOL_USDC_POOL,
        WeirError::PoolMismatch
    );
    let sol_pool = read_pool(
        &accounts[1],
        &accounts[2],
        &accounts[3],
        &SOL_MINT,
        &USDC_MINT,
        9,
        6,
        PoolKind::OrcaWhirlpool,
    )?;
    let sol_pyth = read_pyth(
        &accounts[0],
        &SOL_FEED_ID,
        now,
        token_config.max_price_age,
        token_config.max_conf_bps,
    );
    match sol_pyth {
        Ok(reading) => {
            require!(
                divergence_bps(reading.price_usd, sol_pool.price_quote_per_token)
                    <= token_config.max_divergence_bps,
                WeirError::DivergenceTooWide
            );
            Ok(reading.price_usd)
        }
        Err(PythError::Stale | PythError::Future | PythError::Confidence) => {
            Ok(sol_pool.price_quote_per_token)
        }
        Err(error) => Err(error.into()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::RouteKind;
    use base64::Engine;
    use serde_json::Value;
    use std::str::FromStr;

    const FIXTURE: &str = include_str!("../../tests/fixtures/mainnet-accounts.json");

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

    #[test]
    fn observe_pyth_reads_the_wif_pool_and_sol_leg() {
        let (wif_pyth_key, wif_pyth_owner, mut wif_pyth_data) = fixture("pyth_wif");
        let (wif_pool_key, wif_pool_owner, mut wif_pool_data) = fixture("wif_pool");
        let (wif_base_key, wif_base_owner, mut wif_base_data) = fixture("wif_base_vault");
        let (wif_quote_key, wif_quote_owner, mut wif_quote_data) = fixture("wif_quote_vault");
        let (sol_pyth_key, sol_pyth_owner, mut sol_pyth_data) = fixture("pyth_sol");
        let (sol_pool_key, sol_pool_owner, mut sol_pool_data) = fixture("sol_pool");
        let (sol_a_key, sol_a_owner, mut sol_a_data) = fixture("sol_vault_a");
        let (sol_b_key, sol_b_owner, mut sol_b_data) = fixture("sol_vault_b");
        let (wif_mint, _, _) = fixture("mint_wif");
        let (sol_mint, _, _) = fixture("mint_sol");

        let mut wif_feed = [0u8; 32];
        wif_feed.copy_from_slice(&wif_pyth_data[41..73]);
        let publish = i64::from_le_bytes(wif_pyth_data[93..101].try_into().unwrap());
        let now = publish + 60;

        let mut l0 = 10_000_000u64;
        let mut l1 = 10_000_000u64;
        let mut l2 = 10_000_000u64;
        let mut l3 = 10_000_000u64;
        let mut l4 = 10_000_000u64;
        let mut l5 = 10_000_000u64;
        let mut l6 = 10_000_000u64;
        let mut l7 = 10_000_000u64;
        let wif_pyth = AccountInfo::new(
            &wif_pyth_key,
            false,
            false,
            &mut l0,
            &mut wif_pyth_data,
            &wif_pyth_owner,
            false,
        );
        let wif_pool = AccountInfo::new(
            &wif_pool_key,
            false,
            false,
            &mut l1,
            &mut wif_pool_data,
            &wif_pool_owner,
            false,
        );
        let wif_base = AccountInfo::new(
            &wif_base_key,
            false,
            false,
            &mut l2,
            &mut wif_base_data,
            &wif_base_owner,
            false,
        );
        let wif_quote = AccountInfo::new(
            &wif_quote_key,
            false,
            false,
            &mut l3,
            &mut wif_quote_data,
            &wif_quote_owner,
            false,
        );
        let sol_pyth = AccountInfo::new(
            &sol_pyth_key,
            false,
            false,
            &mut l4,
            &mut sol_pyth_data,
            &sol_pyth_owner,
            false,
        );
        let sol_pool = AccountInfo::new(
            &sol_pool_key,
            false,
            false,
            &mut l5,
            &mut sol_pool_data,
            &sol_pool_owner,
            false,
        );
        let sol_a = AccountInfo::new(
            &sol_a_key,
            false,
            false,
            &mut l6,
            &mut sol_a_data,
            &sol_a_owner,
            false,
        );
        let sol_b = AccountInfo::new(
            &sol_b_key,
            false,
            false,
            &mut l7,
            &mut sol_b_data,
            &sol_b_owner,
            false,
        );

        let accounts = [
            wif_pyth, wif_pool, wif_base, wif_quote, sol_pyth, sol_pool, sol_a, sol_b,
        ];
        let config = TokenConfig {
            mint: wif_mint,
            token_decimals: 6,
            primary: Source::Pyth,
            fallback: Fallback::Dex,
            cross_check: CrossCheck::Dex,
            pyth_feed_id: wif_feed,
            pyth_account: wif_pyth_key,
            pool: wif_pool_key,
            pool_kind: PoolKind::RaydiumAmmV4,
            quote_mint: sol_mint,
            quote_decimals: 9,
            max_price_age: 600,
            max_conf_bps: 100,
            max_divergence_bps: 200,
            depth_floor_usd: 25_000_000_000_000,
            twap_window: 300,
            min_samples: 10,
            cap_usdc: 250_000_000,
            route: RouteKind::TestPool,
            jupiter_program: Pubkey::default(),
            test_pool_token: Pubkey::default(),
            test_pool_usdc: Pubkey::default(),
            bump: 0,
        };

        let (price, depth, source) = observe_pyth(&accounts, &config, now).unwrap();
        assert_eq!(price, 121_454_470);
        assert_eq!(source, Source::Pyth);
        assert!(depth > 25_000_000_000_000, "depth {depth}");

        let (fallback_price, fallback_depth, fallback_source) =
            observe_pyth(&accounts, &config, publish + 700).unwrap();
        assert_eq!(fallback_source, Source::Dex);
        assert!(fallback_price > 0);
        assert!(fallback_depth > 25_000_000_000_000);
    }

    #[test]
    fn observe_dex_reads_the_pepe_pool_and_sol_leg() {
        let (pepe_pool_key, pepe_pool_owner, mut pepe_pool_data) = fixture("pepe_pool");
        let (pepe_v0_key, pepe_v0_owner, mut pepe_v0_data) = fixture("pepe_vault_0");
        let (pepe_v1_key, pepe_v1_owner, mut pepe_v1_data) = fixture("pepe_vault_1");
        let (sol_pyth_key, sol_pyth_owner, mut sol_pyth_data) = fixture("pyth_sol");
        let (sol_pool_key, sol_pool_owner, mut sol_pool_data) = fixture("sol_pool");
        let (sol_a_key, sol_a_owner, mut sol_a_data) = fixture("sol_vault_a");
        let (sol_b_key, sol_b_owner, mut sol_b_data) = fixture("sol_vault_b");
        let (pepe_mint, _, _) = fixture("mint_pepe");
        let (sol_mint, _, _) = fixture("mint_sol");

        let sol_publish = i64::from_le_bytes(sol_pyth_data[93..101].try_into().unwrap());
        let now = sol_publish + 60;

        let mut l0 = 10_000_000u64;
        let mut l1 = 10_000_000u64;
        let mut l2 = 10_000_000u64;
        let mut l3 = 10_000_000u64;
        let mut l4 = 10_000_000u64;
        let mut l5 = 10_000_000u64;
        let mut l6 = 10_000_000u64;
        let pepe_pool = AccountInfo::new(
            &pepe_pool_key,
            false,
            false,
            &mut l0,
            &mut pepe_pool_data,
            &pepe_pool_owner,
            false,
        );
        let pepe_v0 = AccountInfo::new(
            &pepe_v0_key,
            false,
            false,
            &mut l1,
            &mut pepe_v0_data,
            &pepe_v0_owner,
            false,
        );
        let pepe_v1 = AccountInfo::new(
            &pepe_v1_key,
            false,
            false,
            &mut l2,
            &mut pepe_v1_data,
            &pepe_v1_owner,
            false,
        );
        let sol_pyth = AccountInfo::new(
            &sol_pyth_key,
            false,
            false,
            &mut l3,
            &mut sol_pyth_data,
            &sol_pyth_owner,
            false,
        );
        let sol_pool = AccountInfo::new(
            &sol_pool_key,
            false,
            false,
            &mut l4,
            &mut sol_pool_data,
            &sol_pool_owner,
            false,
        );
        let sol_a = AccountInfo::new(
            &sol_a_key,
            false,
            false,
            &mut l5,
            &mut sol_a_data,
            &sol_a_owner,
            false,
        );
        let sol_b = AccountInfo::new(
            &sol_b_key,
            false,
            false,
            &mut l6,
            &mut sol_b_data,
            &sol_b_owner,
            false,
        );

        let accounts = [pepe_pool, pepe_v0, pepe_v1, sol_pyth, sol_pool, sol_a, sol_b];
        let config = TokenConfig {
            mint: pepe_mint,
            token_decimals: 4,
            primary: Source::Dex,
            fallback: Fallback::None,
            cross_check: CrossCheck::None,
            pyth_feed_id: [0u8; 32],
            pyth_account: Pubkey::default(),
            pool: pepe_pool_key,
            pool_kind: PoolKind::RaydiumClmm,
            quote_mint: sol_mint,
            quote_decimals: 9,
            max_price_age: 600,
            max_conf_bps: 100,
            max_divergence_bps: 200,
            depth_floor_usd: 25_000_000_000_000,
            twap_window: 300,
            min_samples: 10,
            cap_usdc: 250_000_000,
            route: RouteKind::TestPool,
            jupiter_program: Pubkey::default(),
            test_pool_token: Pubkey::default(),
            test_pool_usdc: Pubkey::default(),
            bump: 0,
        };

        let (price, depth, source) = observe_dex(&accounts, &config, now).unwrap();
        assert!(price > 3_400 && price < 3_900, "pepe usd {price}");
        assert_eq!(source, Source::Dex);
        assert!(depth > 25_000_000_000_000, "depth {depth}");
    }
}
