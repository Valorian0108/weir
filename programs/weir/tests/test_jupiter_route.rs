//! Direct proof that a real Jupiter v6 route executes on mainnet account state.
//!
//! The route, accounts, and program binaries are fetched by
//! `scripts/fetch-jupiter-fork-route.mjs` and `scripts/fetch-fork-programs.sh`.
//! The test is skipped when the fixtures are absent, so a fresh checkout still
//! builds.

use {
    anchor_lang::solana_program::{
        instruction::{AccountMeta, Instruction},
        pubkey::Pubkey,
    },
    base64::{engine::general_purpose::STANDARD as BASE64, Engine},
    litesvm::LiteSVM,
    serde_json::Value,
    solana_account::Account,
    solana_keypair::Keypair,
    solana_message::{v0, AddressLookupTableAccount, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    std::path::Path,
};

const LAMPORTS: u64 = 10_000_000;
const TOKEN_ACCOUNT_LEN: usize = 165;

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

fn token_data(mint: &Pubkey, owner: &Pubkey, amount: u64, delegate: Option<&Pubkey>, delegated: u64) -> Vec<u8> {
    let mut data = vec![0u8; TOKEN_ACCOUNT_LEN];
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

fn read_token(svm: &LiteSVM, key: &Pubkey) -> (u64, Pubkey, Pubkey) {
    let account = svm.get_account(key).expect("token account exists");
    let amount = u64::from_le_bytes(account.data[64..72].try_into().unwrap());
    let owner = Pubkey::new_from_array(account.data[32..64].try_into().unwrap());
    let mint = Pubkey::new_from_array(account.data[0..32].try_into().unwrap());
    (amount, owner, mint)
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

#[test]
fn real_jupiter_route_executes_and_pays_the_treasury_fee() {
    let fixture_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/jupiter-fork-route.json");
    let programs_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/programs");
    if !fixture_path.exists() || !programs_dir.join("jupiter.so").exists() {
        eprintln!("fork fixtures absent; skipping");
        return;
    }

    let fixture: Value = serde_json::from_str(&std::fs::read_to_string(&fixture_path).unwrap()).unwrap();
    let owner = Keypair::new_from_array([7u8; 32]);
    let owner_key = owner.pubkey();
    let owner_wif_ata: Pubkey = fixture["ownerWifAta"].as_str().unwrap().parse().unwrap();
    let owner_usdc_ata: Pubkey = fixture["ownerUsdcAta"].as_str().unwrap().parse().unwrap();
    let treasury: Pubkey = fixture["treasury"].as_str().unwrap().parse().unwrap();
    let wif_mint: Pubkey = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm".parse().unwrap();
    let usdc_mint: Pubkey = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v".parse().unwrap();

    let mut svm = LiteSVM::new();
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

    // Real mainnet accounts from the route fixture.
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
            svm.set_account(
        key,
                Account { lamports, data, owner, executable: false, rent_epoch: 0 },
            )
            .unwrap();
        }
    }

    // Jupiter's address lookup tables, needed to fit the 50 route accounts.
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
            svm.set_account(
                key,
                Account { lamports: LAMPORTS, data, owner, executable: false, rent_epoch: 0 },
            )
            .unwrap();
            lookup_tables.push(AddressLookupTableAccount { key, addresses });
        }
    }

    // The holder and the two USDC accounts the route pays.
    svm.set_account(
        owner_key,
        Account { lamports: 10_000_000_000, data: Vec::new(), owner: anchor_lang::solana_program::system_program::ID, executable: false, rent_epoch: 0 },
    )
    .unwrap();
    let treasury_owner: Pubkey = fixture["treasuryOwner"].as_str().unwrap().parse().unwrap();
    svm.set_account(
        owner_wif_ata,
        Account {
            lamports: LAMPORTS,
            data: token_data(&wif_mint, &owner_key, 100_000_000_000, None, 0),
            owner: spl_token_id(),
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
    svm.set_account(
        owner_usdc_ata,
        Account { lamports: LAMPORTS, data: token_data(&usdc_mint, &owner_key, 0, None, 0), owner: spl_token_id(), executable: false, rent_epoch: 0 },
    )
    .unwrap();
    svm.set_account(
        treasury,
        Account { lamports: LAMPORTS, data: token_data(&usdc_mint, &treasury_owner, 0, None, 0), owner: spl_token_id(), executable: false, rent_epoch: 0 },
    )
    .unwrap();

    // Mainnet lookup tables were extended at mainnet slots. LiteSVM starts at a
    // low slot, which makes the runtime treat the tables as extended in the
    // current slot and hide the recent addresses. Move the clock past the last
    // extension so the full tables are active.
    let mut clock: anchor_lang::solana_program::clock::Clock = svm.get_sysvar();
    clock.slot = 500_000_000;
    clock.unix_timestamp = 1_800_000_000;
    svm.set_sysvar(&clock);

    let swap = &fixture["build"]["swapInstruction"];
    let program_id: Pubkey = swap["programId"].as_str().unwrap().parse().unwrap();
    let data = BASE64.decode(swap["data"].as_str().unwrap()).unwrap();
    let metas: Vec<AccountMeta> = swap["accounts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|account| {
            let pubkey: Pubkey = account["pubkey"].as_str().unwrap().parse().unwrap();
            let is_signer = account["isSigner"].as_bool().unwrap();
            let is_writable = account["isWritable"].as_bool().unwrap();
            if is_writable {
                AccountMeta::new(pubkey, is_signer)
            } else {
                AccountMeta::new_readonly(pubkey, is_signer)
            }
        })
        .collect();

    let fee_payer = Keypair::new();
    svm.airdrop(&fee_payer.pubkey(), 10_000_000_000).unwrap();

    let result = send(
        &mut svm,
        &fee_payer,
        &[&owner],
        &[
            set_compute_unit_limit(1_400_000),
            Instruction { program_id, accounts: metas, data },
        ],
        &lookup_tables,
    );
    if result.is_err() {
        eprintln!("swap failed: {:?}", result.as_ref().err());
        for log in &result.as_ref().unwrap_err().meta.logs {
            eprintln!("{log}");
        }
    }
    result.expect("the real Jupiter route must execute");

    let (dest_amount, dest_owner, dest_mint) = read_token(&svm, &owner_usdc_ata);
    let (fee_amount, fee_owner, fee_mint) = read_token(&svm, &treasury);
    let (source_amount, _, _) = read_token(&svm, &owner_wif_ata);
    println!("source after: {source_amount}");
    println!("destination: {dest_amount} owner {dest_owner} mint {dest_mint}");
    println!("treasury: {fee_amount} owner {fee_owner} mint {fee_mint}");

    assert!(dest_amount > 0, "destination must receive USDC");
    assert!(fee_amount > 0, "treasury must receive the platform fee");
    assert_eq!(source_amount, 100_000_000_000 - 2_000_000_000);
    let gross = dest_amount + fee_amount;
    let expected_fee = gross * 50 / 10_000;
    assert_eq!(fee_amount, expected_fee, "fee must be the exact 50 bps of gross");
}

fn spl_token_id() -> Pubkey {
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA".parse().unwrap()
}
