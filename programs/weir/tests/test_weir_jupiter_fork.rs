//! The real Jupiter route through the weir program.
//!
//! The holder does not sign the exit. The per-order authority PDA is the
//! delegate on the holder's WIF account and signs the Jupiter CPI through
//! `invoke_signed`. The route, accounts, and programs are the real mainnet
//! fixtures fetched by `scripts/fetch-jupiter-fork-route.mjs` and
//! `scripts/fetch-fork-programs.sh`.

use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{
            clock::Clock,
            instruction::{AccountMeta, Instruction},
            system_program,
        },
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    anchor_spl::token::{spl_token, TokenAccount},
    base64::{engine::general_purpose::STANDARD as BASE64, Engine},
    litesvm::LiteSVM,
    serde_json::Value,
    solana_account::Account,
    solana_keypair::Keypair,
    solana_message::{v0, AddressLookupTableAccount, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    std::path::Path,
    weir::{
        constants::{AUTHORITY_SEED, GLOBAL_SEED, HISTORY_SEED, MANDATE_SEED, POOL_TOKEN_SEED, POOL_USDC_SEED, TOKEN_SEED},
        state::{
            CrossCheck, Fallback, GlobalConfig, Mandate, MandateStatus, PoolKind, PriceHistory,
            RouteKind, Source, TokenConfig, TokenParams,
        },
    },
};

const NOW: i64 = 1_800_000_000;
const HIGH: u64 = 123_600_000;
const SELL: u64 = 98_880_000;
const DEPTH: u64 = 100_000 * 1_000_000_000;
const DEPTH_FLOOR: u64 = 25_000 * 1_000_000_000;
const CAP_USDC: u64 = 250 * 1_000_000;
const ORDER_WIF: u64 = 2_000 * 1_000_000;
const OWNER_WIF: u64 = 100_000 * 1_000_000;
const MAX_AGE: i64 = 180;
const WEEK: i64 = 7 * 24 * 3_600;
const WIF: &str = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const USDC: &str = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUPITER: &str = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &weir::id()).0
}

fn token_data(mint: &Pubkey, owner: &Pubkey, amount: u64, delegate: Option<&Pubkey>, delegated: u64) -> Vec<u8> {
    let mut data = vec![0u8; 165];
    data[0..32].copy_from_slice(mint.as_ref());
    data[32..64].copy_from_slice(owner.as_ref());
    data[64..72].copy_from_slice(&amount.to_le_bytes());
    if let Some(delegate) = delegate {
        data[72..76].copy_from_slice(&1u32.to_le_bytes());
        data[76..108].copy_from_slice(delegate.as_ref());
    }
    data[108] = 1;
    data[109..113].copy_from_slice(&0u32.to_le_bytes());
    data[121..129].copy_from_slice(&delegated.to_le_bytes());
    data[129..133].copy_from_slice(&0u32.to_le_bytes());
    data
}

fn read_token(svm: &LiteSVM, key: &Pubkey) -> TokenAccount {
    let account = svm.get_account(key).expect("token account exists");
    let mut data: &[u8] = &account.data;
    TokenAccount::try_deserialize(&mut data).expect("token account deserializes")
}

fn send(
    svm: &mut LiteSVM,
    payer: &Keypair,
    signers: &[&Keypair],
    instructions: &[Instruction],
    alts: &[AddressLookupTableAccount],
) -> litesvm::types::TransactionResult {
    let blockhash = svm.latest_blockhash();
    let message = v0::Message::try_compile(&payer.pubkey(), instructions, alts, blockhash).unwrap();
    let mut all: Vec<&Keypair> = Vec::with_capacity(signers.len() + 1);
    all.push(payer);
    all.extend_from_slice(signers);
    let tx = VersionedTransaction::try_new(VersionedMessage::V0(message), &all).unwrap();
    svm.send_transaction(tx)
}

fn fresh_payer(svm: &mut LiteSVM) -> Keypair {
    let payer = Keypair::new();
    svm.airdrop(&payer.pubkey(), 10_000_000_000).unwrap();
    payer
}

struct Fork {
    svm: LiteSVM,
    admin: Keypair,
    owner: Keypair,
    keeper: Keypair,
    config: Pubkey,
    token_config: Pubkey,
    history: Pubkey,
    mandate: Pubkey,
    authority: Pubkey,
    token_mint: Pubkey,
    usdc_mint: Pubkey,
    owner_token: Pubkey,
    destination: Pubkey,
    treasury: Pubkey,
    test_pool_token: Pubkey,
    test_pool_usdc: Pubkey,
    lookup_tables: Vec<AddressLookupTableAccount>,
}

fn init_global_ix(f: &Fork) -> Instruction {
    let accounts = weir::accounts::InitializeGlobalConfig {
        admin: f.admin.pubkey(),
        config: f.config,
        usdc_mint: f.usdc_mint,
        treasury: f.treasury,
        system_program: system_program::ID,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::InitializeGlobalConfig { treasury: f.treasury, fee_bps: 50 }.data(),
    }
}

fn params(f: &Fork) -> TokenParams {
    TokenParams {
        primary: Source::Scripted,
        fallback: Fallback::None,
        cross_check: CrossCheck::None,
        pyth_feed_id: [0u8; 32],
        pyth_account: Pubkey::default(),
        pool: Pubkey::default(),
        pool_kind: PoolKind::RaydiumAmmV4,
        quote_mint: f.usdc_mint,
        quote_decimals: 6,
        max_price_age: MAX_AGE,
        max_conf_bps: 100,
        max_divergence_bps: 200,
        depth_floor_usd: DEPTH_FLOOR,
        twap_window: 300,
        min_samples: 10,
        cap_usdc: CAP_USDC,
        route: RouteKind::Jupiter,
        jupiter_program: JUPITER.parse().unwrap(),
    }
}

fn init_token_ix(f: &Fork) -> Instruction {
    let accounts = weir::accounts::InitializeTokenConfig {
        admin: f.admin.pubkey(),
        config: f.config,
        mint: f.token_mint,
        usdc_mint: f.usdc_mint,
        token_config: f.token_config,
        history: f.history,
        test_pool_token: f.test_pool_token,
        test_pool_usdc: f.test_pool_usdc,
        token_program: spl_token::ID,
        system_program: system_program::ID,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::InitializeTokenConfig { params: params(f) }.data(),
    }
}

fn observe_ix(f: &Fork, price: u64, depth: u64) -> Instruction {
    let accounts = weir::accounts::ObservePrice {
        payer: f.admin.pubkey(),
        config: f.config,
        token_config: f.token_config,
        history: f.history,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::ObservePrice { scripted_price_usd: price, scripted_depth_usd: depth }.data(),
    }
}

fn sync_ix(f: &Fork) -> Instruction {
    let accounts = weir::accounts::SyncMandates {
        payer: f.keeper.pubkey(),
        config: f.config,
        token_config: f.token_config,
        history: f.history,
    };
    let mut metas = accounts.to_account_metas(None);
    metas.push(AccountMeta::new(f.mandate, false));
    Instruction {
        program_id: weir::id(),
        accounts: metas,
        data: weir::instruction::SyncMandates {}.data(),
    }
}

fn create_mandate_ix(f: &Fork, amount: u64, expiry: i64) -> Instruction {
    let accounts = weir::accounts::CreateMandate {
        owner: f.owner.pubkey(),
        config: f.config,
        mint: f.token_mint,
        token_config: f.token_config,
        history: f.history,
        mandate: f.mandate,
        authority: f.authority,
        owner_token: f.owner_token,
        destination: f.destination,
        token_program: spl_token::ID,
        system_program: system_program::ID,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::CreateMandate {
            amount,
            stop_bps: 2_000,
            liquidity_drop_bps: 3_000,
            slippage_bps: 500,
            expiry,
        }
        .data(),
    }
}

fn set_compute_unit_limit(units: u32) -> Instruction {
    let mut data = Vec::with_capacity(5);
    data.push(2);
    data.extend_from_slice(&units.to_le_bytes());
    Instruction {
        program_id: "ComputeBudget111111111111111111111111111111".parse().unwrap(),
        accounts: Vec::new(),
        data,
    }
}

fn set_clock(svm: &mut LiteSVM, now: i64, slot: u64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp = now;
    clock.slot = slot;
    svm.set_sysvar(&clock);
}

#[test]
fn weir_sells_through_real_jupiter_without_the_holder() {
    let fixture_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/jupiter-fork-route.json");
    let programs_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/programs");
    if !fixture_path.exists() || !programs_dir.join("jupiter.so").exists() {
        eprintln!("fork fixtures absent; skipping");
        return;
    }

    let fixture: Value = serde_json::from_str(&std::fs::read_to_string(&fixture_path).unwrap()).unwrap();
    let owner = Keypair::new_from_array([7u8; 32]);
    let treasury_owner = Keypair::new_from_array([8u8; 32]);
    let admin = Keypair::new();
    let keeper = Keypair::new();
    let token_mint: Pubkey = WIF.parse().unwrap();
    let usdc_mint: Pubkey = USDC.parse().unwrap();
    let owner_token: Pubkey = fixture["ownerWifAta"].as_str().unwrap().parse().unwrap();
    let destination: Pubkey = fixture["ownerUsdcAta"].as_str().unwrap().parse().unwrap();
    let treasury: Pubkey = fixture["treasury"].as_str().unwrap().parse().unwrap();
    let config = pda(&[GLOBAL_SEED]);
    let token_config = pda(&[TOKEN_SEED, token_mint.as_ref()]);
    let history = pda(&[HISTORY_SEED, token_mint.as_ref()]);
    let mandate = pda(&[MANDATE_SEED, owner.pubkey().as_ref(), token_mint.as_ref()]);
    let authority = pda(&[AUTHORITY_SEED, mandate.as_ref()]);
    let test_pool_token = pda(&[POOL_TOKEN_SEED, token_mint.as_ref()]);
    let test_pool_usdc = pda(&[POOL_USDC_SEED, token_mint.as_ref()]);

    let mut svm = LiteSVM::new();
    let weir_bytes = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/weir.so"));
    svm.add_program(weir::id(), weir_bytes).unwrap();
    let programs: [(&str, &str); 6] = [
        ("jupiter.so", "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4"),
        ("raydium_amm.so", "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"),
        ("whirlpool.so", "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"),
        ("pancake.so", "HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq"),
        ("bisonfi.so", "BiSoNHVpsVZW2F7rx2eQ59yQwKxzU5NvBcmKshCSUypi"),
        ("memo.so", "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
    ];
    for (file, id) in programs {
        let bytes = std::fs::read(programs_dir.join(file)).unwrap();
        let id: Pubkey = id.parse().unwrap();
        svm.add_program(id, &bytes).unwrap();
    }

    // Real mainnet accounts and lookup tables.
    if let Some(accounts) = fixture["accounts"].as_object() {
        for (key, value) in accounts {
            if value.is_null() {
                continue;
            }
            let key: Pubkey = key.parse().unwrap();
            let owner: Pubkey = value["owner"].as_str().unwrap().parse().unwrap();
            let data = BASE64.decode(value["data"].as_str().unwrap()).unwrap();
            let lamports = value["lamports"].as_u64().unwrap();
            let executable = value["executable"].as_bool().unwrap();
            if executable {
                continue;
            }
            svm.set_account(key, Account { lamports, data, owner, executable: false, rent_epoch: 0 }).unwrap();
        }
    }
    let mut lookup_tables = Vec::new();
    if let Some(alts) = fixture["alts"].as_object() {
        for (key, value) in alts {
            if value.is_null() {
                continue;
            }
            let key: Pubkey = key.parse().unwrap();
            let data = BASE64.decode(value["data"].as_str().unwrap()).unwrap();
            let owner: Pubkey = value["owner"].as_str().unwrap().parse().unwrap();
            let count = data.len().saturating_sub(56) / 32;
            let mut addresses = Vec::with_capacity(count);
            for i in 0..count {
                let start = 56 + i * 32;
                addresses.push(Pubkey::new_from_array(data[start..start + 32].try_into().unwrap()));
            }
            svm.set_account(key, Account { lamports: 10_000_000, data, owner, executable: false, rent_epoch: 0 }).unwrap();
            lookup_tables.push(AddressLookupTableAccount { key, addresses });
        }
    }

    // The clock must be past the mainnet lookup table extensions and past the
    // Orca pool oracle timestamp.
    set_clock(&mut svm, NOW - 300, 500_000_000);
    svm.airdrop(&admin.pubkey(), 10_000_000_000).unwrap();
    svm.airdrop(&keeper.pubkey(), 10_000_000_000).unwrap();
    svm.airdrop(&owner.pubkey(), 10_000_000_000).unwrap();
    svm.set_account(
        owner.pubkey(),
        Account { lamports: 10_000_000_000, data: Vec::new(), owner: system_program::ID, executable: false, rent_epoch: 0 },
    )
    .unwrap();
    svm.set_account(
        owner_token,
        Account {
            lamports: 10_000_000,
            data: token_data(&token_mint, &owner.pubkey(), OWNER_WIF, Some(&authority), ORDER_WIF),
            owner: spl_token::ID,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
    svm.set_account(
        destination,
        Account { lamports: 10_000_000, data: token_data(&usdc_mint, &owner.pubkey(), 0, None, 0), owner: spl_token::ID, executable: false, rent_epoch: 0 },
    )
    .unwrap();
    svm.set_account(
        treasury,
        Account { lamports: 10_000_000, data: token_data(&usdc_mint, &treasury_owner.pubkey(), 0, None, 0), owner: spl_token::ID, executable: false, rent_epoch: 0 },
    )
    .unwrap();

    let mut fork = Fork {
        svm,
        admin,
        owner,
        keeper,
        config,
        token_config,
        history,
        mandate,
        authority,
        token_mint,
        usdc_mint,
        owner_token,
        destination,
        treasury,
        test_pool_token,
        test_pool_usdc,
        lookup_tables,
    };

    let payer = fresh_payer(&mut fork.svm);
    let ix = init_global_ix(&fork);
    let result = send(&mut fork.svm, &payer, &[&fork.admin], &[ix], &[]);
    assert!(result.is_ok(), "init_global failed: {result:?}");
    let payer = fresh_payer(&mut fork.svm);
    let ix = init_token_ix(&fork);
    let result = send(&mut fork.svm, &payer, &[&fork.admin], &[ix], &[]);
    assert!(result.is_ok(), "init_token failed: {result:?}");

    // The holder approves the order authority as the delegate.
    let approve_ix = spl_token::instruction::approve(
        &spl_token::ID,
        &fork.owner_token,
        &fork.authority,
        &fork.owner.pubkey(),
        &[],
        ORDER_WIF,
    )
    .unwrap();
    let payer = fresh_payer(&mut fork.svm);
    let result = send(&mut fork.svm, &payer, &[&fork.owner], &[approve_ix], &[]);
    assert!(result.is_ok(), "approve failed: {result:?}");

    // Seed the high.
    for i in 0..10 {
        set_clock(&mut fork.svm, NOW - 300 + i * 30, 500_000_000 + i as u64);
        let payer = fresh_payer(&mut fork.svm);
        let ix = observe_ix(&fork, HIGH, DEPTH);
        let result = send(&mut fork.svm, &payer, &[&fork.admin], &[ix], &[]);
        assert!(result.is_ok(), "seed observe failed: {result:?}");
    }
    set_clock(&mut fork.svm, NOW, 500_000_010);
    let payer = fresh_payer(&mut fork.svm);
    let ix = create_mandate_ix(&fork, ORDER_WIF, NOW + WEEK);
    let result = send(&mut fork.svm, &payer, &[&fork.owner], &[ix], &[]);
    assert!(result.is_ok(), "create_mandate failed: {result:?}");

    // Move the TWAP below the stop, then confirm twice: one sync to arm,
    // one new sample and a second sync at least 30 seconds later to confirm.
    for i in 0..10 {
        set_clock(&mut fork.svm, NOW + 30 + i * 30, 500_000_011 + i as u64);
        let payer = fresh_payer(&mut fork.svm);
        let ix = observe_ix(&fork, SELL, DEPTH);
        let result = send(&mut fork.svm, &payer, &[&fork.admin], &[ix], &[]);
        assert!(result.is_ok(), "confirm observe failed: {result:?}");
    }
    let payer = fresh_payer(&mut fork.svm);
    let ix = sync_ix(&fork);
    let result = send(&mut fork.svm, &payer, &[&fork.keeper], &[ix], &[]);
    assert!(result.is_ok(), "first sync failed: {result:?}");

    set_clock(&mut fork.svm, NOW + 330, 500_000_021);
    let payer = fresh_payer(&mut fork.svm);
    let ix = observe_ix(&fork, SELL, DEPTH);
    let result = send(&mut fork.svm, &payer, &[&fork.admin], &[ix], &[]);
    assert!(result.is_ok(), "second confirm observe failed: {result:?}");
    let payer = fresh_payer(&mut fork.svm);
    let ix = sync_ix(&fork);
    let result = send(&mut fork.svm, &payer, &[&fork.keeper], &[ix], &[]);
    assert!(result.is_ok(), "second sync failed: {result:?}");

    let mandate_before: Mandate = {
        let account = fork.svm.get_account(&fork.mandate).unwrap();
        let mut data: &[u8] = &account.data;
        Mandate::try_deserialize(&mut data).unwrap()
    };
    assert_eq!(mandate_before.status, MandateStatus::Active);

    // Build the exit with the route accounts, replacing the holder signer with
    // the order authority PDA in the Jupiter account list.
    let swap = &fixture["build"]["swapInstruction"];
    let route_data = BASE64.decode(swap["data"].as_str().unwrap()).unwrap();
    let route_accounts = swap["accounts"].as_array().unwrap();
    let accounts = weir::accounts::ExecuteExit {
        caller: fork.keeper.pubkey(),
        config: fork.config,
        token_config: fork.token_config,
        history: fork.history,
        mandate: fork.mandate,
        owner: fork.owner.pubkey(),
        authority: fork.authority,
        owner_token: fork.owner_token,
        destination: fork.destination,
        test_pool_token: fork.test_pool_token,
        test_pool_usdc: fork.test_pool_usdc,
        treasury: fork.treasury,
        token_program: spl_token::ID,
    };
    let mut metas = accounts.to_account_metas(None);
    metas.push(AccountMeta::new_readonly(JUPITER.parse().unwrap(), false));
    for (index, account) in route_accounts.iter().enumerate() {
        let key = if index == 1 {
            fork.authority
        } else {
            account["pubkey"].as_str().unwrap().parse().unwrap()
        };
        let writable = account["isWritable"].as_bool().unwrap();
        metas.push(if writable {
            AccountMeta::new(key, false)
        } else {
            AccountMeta::new_readonly(key, false)
        });
    }
    let exit_ix = Instruction {
        program_id: weir::id(),
        accounts: metas,
        data: weir::instruction::ExecuteExit {
            mandate_id: mandate_before.mandate_id,
            quoted_usdc_out: 0,
            trigger: 0,
            route_data,
        }
        .data(),
    };

    let dest_before = read_token(&fork.svm, &fork.destination).amount;
    let treasury_before = read_token(&fork.svm, &fork.treasury).amount;
    let source_before = read_token(&fork.svm, &fork.owner_token).amount;

    let payer = fresh_payer(&mut fork.svm);
    let result = send(&mut fork.svm, &payer, &[&fork.keeper], &[set_compute_unit_limit(1_400_000), exit_ix], &fork.lookup_tables);
    if result.is_err() {
        eprintln!("exit failed: {:?}", result.as_ref().err());
        for log in &result.as_ref().unwrap_err().meta.logs {
            eprintln!("{log}");
        }
    }
    result.expect("the weir exit through real Jupiter must succeed");

    let dest_after = read_token(&fork.svm, &fork.destination).amount;
    let treasury_after = read_token(&fork.svm, &fork.treasury).amount;
    let source_after = read_token(&fork.svm, &fork.owner_token).amount;
    let mandate_after: Mandate = {
        let account = fork.svm.get_account(&fork.mandate).unwrap();
        let mut data: &[u8] = &account.data;
        Mandate::try_deserialize(&mut data).unwrap()
    };

    let net = dest_after - dest_before;
    let fee = treasury_after - treasury_before;
    let gross = net + fee;
    println!("net {net} fee {fee} gross {gross}");
    println!("source {} -> {}", source_before, source_after);

    assert_eq!(source_before - source_after, ORDER_WIF, "the order amount must leave the holder");
    assert_eq!(mandate_after.status, MandateStatus::Exited);
    assert_eq!(mandate_after.usdc_out, net);
    assert_eq!(mandate_after.fee_usdc, fee);
    assert!(net > 0 && fee > 0);
    assert_eq!(fee, gross * 50 / 10_000, "fee must be the exact 50 bps of gross");

    let global: GlobalConfig = {
        let account = fork.svm.get_account(&fork.config).unwrap();
        let mut data: &[u8] = &account.data;
        GlobalConfig::try_deserialize(&mut data).unwrap()
    };
    assert_eq!(global.treasury, fork.treasury);
    let token: TokenConfig = {
        let account = fork.svm.get_account(&fork.token_config).unwrap();
        let mut data: &[u8] = &account.data;
        TokenConfig::try_deserialize(&mut data).unwrap()
    };
    assert_eq!(token.route as u8, RouteKind::Jupiter as u8);
    let history: PriceHistory = {
        let account = fork.svm.get_account(&fork.history).unwrap();
        let size = std::mem::size_of::<PriceHistory>();
        *bytemuck::from_bytes::<PriceHistory>(&account.data[8..8 + size])
    };
    assert!(history.twap_valid != 0);
}

