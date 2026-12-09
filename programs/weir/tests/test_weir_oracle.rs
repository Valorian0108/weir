//! The real Pyth and pool path through the `observe_price` instruction.
//!
//! The unit tests exercise `observe_pyth` and `observe_dex` directly. This
//! test injects the real mainnet accounts into LiteSVM, initializes a WIF
//! token config with the real Pyth feed and the real WIF/SOL and SOL/USDC
//! pools, and runs the actual instruction twice: fresh Pyth, then stale Pyth
//! with the DEX fallback.

use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{
            clock::Clock,
            instruction::{AccountMeta, Instruction},
            system_instruction, system_program,
        },
        InstructionData, ToAccountMetas,
    },
    anchor_spl::token::spl_token,
    base64::Engine,
    litesvm::LiteSVM,
    serde_json::Value,
    solana_account::Account,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    std::str::FromStr,
    weir::{
        constants::{
            GLOBAL_SEED, HISTORY_SEED, MAX_SAMPLES, POOL_TOKEN_SEED, POOL_USDC_SEED, TOKEN_SEED,
        },
        state::{
            CrossCheck, Fallback, PoolKind, PriceHistory, RouteKind, Source, TokenParams,
        },
    },
};

const FIXTURE: &str = include_str!("fixtures/mainnet-accounts.json");
const LAMPORTS: u64 = 10_000_000;
const TOKEN_ACCOUNT_LEN: u64 = 165;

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

fn set_real(svm: &mut LiteSVM, name: &str) -> Pubkey {
    let (key, owner, data) = fixture(name);
    svm.set_account(
        key,
        Account {
            lamports: LAMPORTS,
            data,
            owner,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
    key
}

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &weir::id()).0
}

fn send(
    svm: &mut LiteSVM,
    _payer: &Keypair,
    signers: &[&Keypair],
    instructions: &[Instruction],
) -> litesvm::types::TransactionResult {
    let fee_payer = Keypair::new();
    svm.airdrop(&fee_payer.pubkey(), 1_000_000_000).unwrap();
    let blockhash = svm.latest_blockhash();
    let message = Message::new_with_blockhash(instructions, Some(&fee_payer.pubkey()), &blockhash);
    let mut all: Vec<&Keypair> = Vec::with_capacity(signers.len() + 1);
    all.push(&fee_payer);
    all.extend_from_slice(signers);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(message), &all).unwrap();
    svm.send_transaction(tx)
}

fn create_token_account(
    svm: &mut LiteSVM,
    payer: &Keypair,
    account: &Keypair,
    mint: &Pubkey,
    owner: &Pubkey,
) {
    let instructions = [
        system_instruction::create_account(
            &payer.pubkey(),
            &account.pubkey(),
            LAMPORTS,
            TOKEN_ACCOUNT_LEN,
            &spl_token::ID,
        ),
        spl_token::instruction::initialize_account(
            &spl_token::ID,
            &account.pubkey(),
            mint,
            owner,
        )
        .unwrap(),
    ];
    let result = send(svm, payer, &[payer, account], &instructions);
    assert!(result.is_ok(), "create_token_account failed: {result:?}");
}

fn set_clock(svm: &mut LiteSVM, now: i64, slot: u64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp = now;
    clock.slot = slot;
    svm.set_sysvar(&clock);
}

fn init_global_ix(
    admin: Pubkey,
    config: Pubkey,
    usdc_mint: Pubkey,
    treasury: Pubkey,
) -> Instruction {
    let accounts = weir::accounts::InitializeGlobalConfig {
        admin,
        config,
        usdc_mint,
        treasury,
        system_program: system_program::ID,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::InitializeGlobalConfig {
            treasury,
            fee_bps: 50,
        }
        .data(),
    }
}

fn init_token_ix(
    admin: Pubkey,
    config: Pubkey,
    mint: Pubkey,
    usdc_mint: Pubkey,
    token_config: Pubkey,
    history: Pubkey,
    test_pool_token: Pubkey,
    test_pool_usdc: Pubkey,
    params: TokenParams,
) -> Instruction {
    let accounts = weir::accounts::InitializeTokenConfig {
        admin,
        config,
        mint,
        usdc_mint,
        token_config,
        history,
        test_pool_token,
        test_pool_usdc,
        token_program: spl_token::ID,
        system_program: system_program::ID,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::InitializeTokenConfig { params }.data(),
    }
}

fn observe_ix(
    payer: Pubkey,
    config: Pubkey,
    token_config: Pubkey,
    history: Pubkey,
    remaining: &[Pubkey],
) -> Instruction {
    let accounts = weir::accounts::ObservePrice {
        payer,
        config,
        token_config,
        history,
    };
    let mut metas = accounts.to_account_metas(None);
    for key in remaining {
        metas.push(AccountMeta::new_readonly(*key, false));
    }
    Instruction {
        program_id: weir::id(),
        accounts: metas,
        data: weir::instruction::ObservePrice {
            scripted_price_usd: 0,
            scripted_depth_usd: 0,
        }
        .data(),
    }
}

fn read_history(svm: &LiteSVM, key: &Pubkey) -> PriceHistory {
    let account = svm.get_account(key).expect("history exists");
    let size = std::mem::size_of::<PriceHistory>();
    *bytemuck::from_bytes::<PriceHistory>(&account.data[8..8 + size])
}

#[test]
fn observes_the_real_wif_pyth_and_falls_back_to_the_pool() {
    let wif_mint = fixture("mint_wif").0;
    let sol_mint = fixture("mint_sol").0;
    let usdc_mint = fixture("mint_usdc").0;
    let pyth_wif = fixture("pyth_wif").0;
    let pyth_sol = fixture("pyth_sol").0;
    let wif_pool = fixture("wif_pool").0;
    let wif_base = fixture("wif_base_vault").0;
    let wif_quote = fixture("wif_quote_vault").0;
    let sol_pool = fixture("sol_pool").0;
    let sol_a = fixture("sol_vault_a").0;
    let sol_b = fixture("sol_vault_b").0;
    let (_, _, pyth_data) = fixture("pyth_wif");
    let mut feed = [0u8; 32];
    feed.copy_from_slice(&pyth_data[41..73]);
    let publish = i64::from_le_bytes(pyth_data[93..101].try_into().unwrap());

    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/weir.so"));
    svm.add_program(weir::id(), bytes).unwrap();
    for name in [
        "mint_wif",
        "mint_sol",
        "mint_usdc",
        "pyth_wif",
        "pyth_sol",
        "wif_pool",
        "wif_base_vault",
        "wif_quote_vault",
        "sol_pool",
        "sol_vault_a",
        "sol_vault_b",
    ] {
        set_real(&mut svm, name);
    }

    let admin = Keypair::new();
    svm.airdrop(&admin.pubkey(), 10_000_000_000).unwrap();
    let treasury = Keypair::new();
    create_token_account(&mut svm, &admin, &treasury, &usdc_mint, &admin.pubkey());

    let config = pda(&[GLOBAL_SEED]);
    let token_config = pda(&[TOKEN_SEED, wif_mint.as_ref()]);
    let history = pda(&[HISTORY_SEED, wif_mint.as_ref()]);
    let test_pool_token = pda(&[POOL_TOKEN_SEED, wif_mint.as_ref()]);
    let test_pool_usdc = pda(&[POOL_USDC_SEED, wif_mint.as_ref()]);

    let params = TokenParams {
        primary: Source::Pyth,
        fallback: Fallback::Dex,
        cross_check: CrossCheck::Dex,
        pyth_feed_id: feed,
        pyth_account: pyth_wif,
        pool: wif_pool,
        pool_kind: PoolKind::RaydiumAmmV4,
        quote_mint: sol_mint,
        quote_decimals: 9,
        max_price_age: 600,
        max_conf_bps: 100,
        max_divergence_bps: 200,
        depth_floor_usd: 25_000_000_000_000,
        twap_window: 300,
        min_samples: 2,
        cap_usdc: 250_000_000,
        route: RouteKind::TestPool,
        jupiter_program: Pubkey::default(),
    };

    let result = send(
        &mut svm,
        &admin,
        &[&admin],
        &[init_global_ix(
            admin.pubkey(),
            config,
            usdc_mint,
            treasury.pubkey(),
        )],
    );
    assert!(result.is_ok(), "init_global failed: {result:?}");
    let result = send(
        &mut svm,
        &admin,
        &[&admin],
        &[init_token_ix(
            admin.pubkey(),
            config,
            wif_mint,
            usdc_mint,
            token_config,
            history,
            test_pool_token,
            test_pool_usdc,
            params,
        )],
    );
    assert!(result.is_ok(), "init_token failed: {result:?}");

    let remaining = [
        pyth_wif, wif_pool, wif_base, wif_quote, pyth_sol, sol_pool, sol_a, sol_b,
    ];

    set_clock(&mut svm, publish + 60, 100);
    let result = send(
        &mut svm,
        &admin,
        &[&admin],
        &[observe_ix(
            admin.pubkey(),
            config,
            token_config,
            history,
            &remaining,
        )],
    );
    assert!(result.is_ok(), "first observe failed: {result:?}");
    let first = read_history(&svm, &history);
    assert!(first.twap_valid == 0, "one sample must not be a valid TWAP");

    set_clock(&mut svm, publish + 61, 101);
    let result = send(
        &mut svm,
        &admin,
        &[&admin],
        &[observe_ix(
            admin.pubkey(),
            config,
            token_config,
            history,
            &remaining,
        )],
    );
    assert!(result.is_ok(), "second observe failed: {result:?}");
    let second = read_history(&svm, &history);
    assert!(second.twap_valid != 0, "two samples must be a valid TWAP");
    assert_eq!(second.spot_usd, 121_454_470);
    assert!(second.depth_usd > 25_000_000_000_000);
    let last = (second.head as usize + MAX_SAMPLES - 1) % MAX_SAMPLES;
    assert_eq!(second.samples[last].source, Source::Pyth as u8);

    set_clock(&mut svm, publish + 700, 200);
    let result = send(
        &mut svm,
        &admin,
        &[&admin],
        &[observe_ix(
            admin.pubkey(),
            config,
            token_config,
            history,
            &remaining,
        )],
    );
    assert!(result.is_ok(), "fallback observe failed: {result:?}");
    let third = read_history(&svm, &history);
    let last = (third.head as usize + MAX_SAMPLES - 1) % MAX_SAMPLES;
    assert_eq!(third.samples[last].source, Source::Dex as u8);
    assert!(third.spot_usd > 0);
    assert_ne!(third.spot_usd, 121_454_470);
}
