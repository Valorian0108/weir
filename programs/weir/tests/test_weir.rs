use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{
            clock::Clock,
            instruction::{AccountMeta, Instruction},
            program_option::COption,
            system_instruction,
            system_program,
        },
        AccountDeserialize,
        InstructionData,
        ToAccountMetas,
    },
    anchor_spl::token::{spl_token, TokenAccount},
    litesvm::LiteSVM,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    weir::{
        constants::{AUTHORITY_SEED, GLOBAL_SEED, HISTORY_SEED, MANDATE_SEED, POOL_TOKEN_SEED, POOL_USDC_SEED, TOKEN_SEED},
        error::WeirError,
        state::{
            CrossCheck, Fallback, GlobalConfig, Mandate, MandateStatus, PoolKind, PriceHistory,
            RouteKind, Source, TokenConfig, TokenParams,
        },
    },
};

const MINT_LEN: u64 = 82;
const TOKEN_ACCOUNT_LEN: u64 = 165;
const ACCOUNT_LAMPORTS: u64 = 10_000_000;
const USDC: u64 = 1_000_000;
const CAP_USDC: u64 = 250 * USDC;
const MAX_AGE: i64 = 180;
const HIGH: u64 = 123_600_000;
const SELL: u64 = 98_880_000;
const DROP: u64 = 90_000_000;
const DEPTH: u64 = 100_000 * 1_000_000_000;
const DEPTH_FLOOR: u64 = 25_000 * 1_000_000_000;
const OWNER_WIF: u64 = 100_000 * USDC;
const ORDER_WIF: u64 = 2_000 * USDC;
const GROSS: u64 = 197_760_000;
const FEE: u64 = 988_800;
const NET: u64 = 196_771_200;
const FLOOR: u64 = 187_872_000;
const START_TIME: i64 = 1_700_000_000;
const START_SLOT: u64 = 100;
const WEEK: i64 = 7 * 24 * 3_600;

struct Fixture {
    svm: LiteSVM,
    payer: Keypair,
    owner: Keypair,
    keeper: Keypair,
    token_mint: Keypair,
    usdc_mint: Keypair,
    owner_token: Keypair,
    destination: Keypair,
    other_usdc: Keypair,
    treasury: Keypair,
    config: Pubkey,
    token_config: Pubkey,
    history: Pubkey,
    mandate: Pubkey,
    authority: Pubkey,
    test_pool_token: Pubkey,
    test_pool_usdc: Pubkey,
    route: RouteKind,
    jupiter_program: Pubkey,
    mock_token_vault: Pubkey,
    mock_usdc_vault: Pubkey,
    mock_vault_authority: Pubkey,
    now: i64,
    slot: u64,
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
    // A fresh fee payer per transaction keeps identical instruction payloads
    // from colliding on the same signature in LiteSVM.
    let fee_payer = Keypair::new();
    svm.airdrop(&fee_payer.pubkey(), 1_000_000_000).unwrap();
    let blockhash = svm.latest_blockhash();
    let message =
        Message::new_with_blockhash(instructions, Some(&fee_payer.pubkey()), &blockhash);
    let mut all: Vec<&Keypair> = Vec::with_capacity(signers.len() + 1);
    all.push(&fee_payer);
    all.extend_from_slice(signers);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(message), &all).unwrap();
    svm.send_transaction(tx)
}

fn create_mint(svm: &mut LiteSVM, payer: &Keypair, mint: &Keypair, decimals: u8) {
    let instructions = [
        system_instruction::create_account(
            &payer.pubkey(),
            &mint.pubkey(),
            ACCOUNT_LAMPORTS,
            MINT_LEN,
            &spl_token::ID,
        ),
        spl_token::instruction::initialize_mint(
            &spl_token::ID,
            &mint.pubkey(),
            &payer.pubkey(),
            None,
            decimals,
        )
        .unwrap(),
    ];
    let result = send(svm, payer, &[payer, mint], &instructions);
    assert!(result.is_ok(), "create_mint failed: {result:?}");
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
            ACCOUNT_LAMPORTS,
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

fn mint_to(svm: &mut LiteSVM, payer: &Keypair, mint: &Pubkey, account: &Pubkey, amount: u64) {
    let instruction = spl_token::instruction::mint_to(
        &spl_token::ID,
        mint,
        account,
        &payer.pubkey(),
        &[],
        amount,
    )
    .unwrap();
    let result = send(svm, payer, &[payer], &[instruction]);
    assert!(result.is_ok(), "mint_to failed: {result:?}");
}

fn approve(svm: &mut LiteSVM, owner: &Keypair, source: &Pubkey, delegate: &Pubkey, amount: u64) {
    let instruction = spl_token::instruction::approve(
        &spl_token::ID,
        source,
        delegate,
        &owner.pubkey(),
        &[],
        amount,
    )
    .unwrap();
    let result = send(svm, owner, &[owner], &[instruction]);
    assert!(result.is_ok(), "approve failed: {result:?}");
}

fn read_account<T: AccountDeserialize>(svm: &LiteSVM, key: &Pubkey) -> T {
    let account = svm.get_account(key).expect("account must exist");
    let mut data: &[u8] = &account.data;
    T::try_deserialize(&mut data).expect("account must deserialize")
}

fn read_token(svm: &LiteSVM, address: &Pubkey) -> TokenAccount {
    read_account(svm, address)
}

fn assert_custom_error(result: litesvm::types::TransactionResult, expected: WeirError) {
    let failed = result.expect_err("expected a failed transaction");
    let code = 6000 + expected as u32;
    let debug = format!("{:?}", failed.err);
    if !debug.contains(&format!("Custom({code})")) {
        println!("logs: {:?}", failed.meta.logs);
    }
    assert!(
        debug.contains(&format!("Custom({code})")),
        "expected {expected:?} ({code}), got {debug}"
    );
}

fn init_global_ix(f: &Fixture) -> Instruction {
    let accounts = weir::accounts::InitializeGlobalConfig {
        admin: f.payer.pubkey(),
        config: f.config,
        usdc_mint: f.usdc_mint.pubkey(),
        treasury: f.treasury.pubkey(),
        system_program: system_program::ID,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::InitializeGlobalConfig {
            treasury: f.treasury.pubkey(),
            fee_bps: 50,
        }
        .data(),
    }
}

fn params(f: &Fixture) -> TokenParams {
    TokenParams {
        primary: Source::Scripted,
        fallback: Fallback::None,
        cross_check: CrossCheck::None,
        pyth_feed_id: [0u8; 32],
        pyth_account: Pubkey::default(),
        pool: Pubkey::default(),
        pool_kind: PoolKind::RaydiumAmmV4,
        quote_mint: f.usdc_mint.pubkey(),
        quote_decimals: 6,
        max_price_age: MAX_AGE,
        max_conf_bps: 100,
        max_divergence_bps: 200,
        depth_floor_usd: DEPTH_FLOOR,
        twap_window: 300,
        min_samples: 10,
        cap_usdc: CAP_USDC,
        route: f.route,
        jupiter_program: f.jupiter_program,
    }
}

fn init_token_ix(f: &Fixture) -> Instruction {
    let accounts = weir::accounts::InitializeTokenConfig {
        admin: f.payer.pubkey(),
        config: f.config,
        mint: f.token_mint.pubkey(),
        usdc_mint: f.usdc_mint.pubkey(),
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
        data: weir::instruction::InitializeTokenConfig {
            params: params(f),
        }
        .data(),
    }
}

fn observe_ix(f: &Fixture, price: u64, depth: u64) -> Instruction {
    let accounts = weir::accounts::ObservePrice {
        payer: f.payer.pubkey(),
        config: f.config,
        token_config: f.token_config,
        history: f.history,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::ObservePrice {
            scripted_price_usd: price,
            scripted_depth_usd: depth,
        }
        .data(),
    }
}

fn sync_ix(f: &Fixture) -> Instruction {
    let accounts = weir::accounts::SyncMandates {
        payer: f.keeper.pubkey(),
        config: f.config,
        token_config: f.token_config,
        history: f.history,
    };
    let mut metas = accounts.to_account_metas(None);
    metas.push(anchor_lang::solana_program::instruction::AccountMeta::new(
        f.mandate, false,
    ));
    Instruction {
        program_id: weir::id(),
        accounts: metas,
        data: weir::instruction::SyncMandates {}.data(),
    }
}

fn create_mandate_ix(f: &Fixture, amount: u64, expiry: i64) -> Instruction {
    let accounts = weir::accounts::CreateMandate {
        owner: f.owner.pubkey(),
        config: f.config,
        mint: f.token_mint.pubkey(),
        token_config: f.token_config,
        history: f.history,
        mandate: f.mandate,
        authority: f.authority,
        owner_token: f.owner_token.pubkey(),
        destination: f.destination.pubkey(),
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

fn exit_ix(f: &Fixture, mandate_id: u64, quote: u64, destination: Pubkey, trigger: u8) -> Instruction {
    let accounts = weir::accounts::ExecuteExit {
        caller: f.keeper.pubkey(),
        config: f.config,
        token_config: f.token_config,
        history: f.history,
        mandate: f.mandate,
        owner: f.owner.pubkey(),
        authority: f.authority,
        owner_token: f.owner_token.pubkey(),
        destination,
        test_pool_token: f.test_pool_token,
        test_pool_usdc: f.test_pool_usdc,
        treasury: f.treasury.pubkey(),
        token_program: spl_token::ID,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::ExecuteExit {
            mandate_id,
            quoted_usdc_out: quote,
            trigger,
            route_data: vec![],
        }
        .data(),
    }
}

fn revoke_ix(f: &Fixture) -> Instruction {
    let accounts = weir::accounts::Revoke {
        owner: f.owner.pubkey(),
        mandate: f.mandate,
        owner_token: f.owner_token.pubkey(),
        token_program: spl_token::ID,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::Revoke {}.data(),
    }
}

fn expire_ix(f: &Fixture) -> Instruction {
    let accounts = weir::accounts::Expire {
        caller: f.keeper.pubkey(),
        mandate: f.mandate,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::Expire {}.data(),
    }
}

fn close_ix(f: &Fixture) -> Instruction {
    let accounts = weir::accounts::CloseMandate {
        owner: f.owner.pubkey(),
        mandate: f.mandate,
        owner_token: f.owner_token.pubkey(),
        token_program: spl_token::ID,
    };
    Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::CloseMandate {}.data(),
    }
}

impl Fixture {
    fn new_with(samples: usize, route: RouteKind, jupiter_program: Pubkey) -> Self {
        let payer = Keypair::new();
        let owner = Keypair::new();
        let keeper = Keypair::new();
        let token_mint = Keypair::new();
        let usdc_mint = Keypair::new();
        let owner_token = Keypair::new();
        let destination = Keypair::new();
        let other_usdc = Keypair::new();
        let treasury = Keypair::new();

        let config = pda(&[GLOBAL_SEED]);
        let token_config = pda(&[TOKEN_SEED, token_mint.pubkey().as_ref()]);
        let history = pda(&[HISTORY_SEED, token_mint.pubkey().as_ref()]);
        let mandate = pda(&[
            MANDATE_SEED,
            owner.pubkey().as_ref(),
            token_mint.pubkey().as_ref(),
        ]);
        let authority = pda(&[AUTHORITY_SEED, mandate.as_ref()]);
        let test_pool_token = pda(&[POOL_TOKEN_SEED, token_mint.pubkey().as_ref()]);
        let test_pool_usdc = pda(&[POOL_USDC_SEED, token_mint.pubkey().as_ref()]);

        let mut svm = LiteSVM::new();
        let bytes = include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../target/deploy/weir.so"
        ));
        svm.add_program(weir::id(), bytes).unwrap();
        svm.airdrop(&payer.pubkey(), 10_000_000_000).unwrap();
        svm.airdrop(&owner.pubkey(), 1_000_000_000).unwrap();
        svm.airdrop(&keeper.pubkey(), 1_000_000_000).unwrap();

        let mut fixture = Fixture {
            svm,
            payer,
            owner,
            keeper,
            token_mint,
            usdc_mint,
            owner_token,
            destination,
            other_usdc,
            treasury,
            config,
            token_config,
            history,
            mandate,
            authority,
            test_pool_token,
            test_pool_usdc,
            route,
            jupiter_program,
            mock_token_vault: Pubkey::default(),
            mock_usdc_vault: Pubkey::default(),
            mock_vault_authority: Pubkey::default(),
            now: START_TIME,
            slot: START_SLOT,
        };
        fixture.set_clock(START_TIME - 300, START_SLOT);

        create_mint(
            &mut fixture.svm,
            &fixture.payer,
            &fixture.token_mint,
            6,
        );
        create_mint(&mut fixture.svm, &fixture.payer, &fixture.usdc_mint, 6);
        create_token_account(
            &mut fixture.svm,
            &fixture.payer,
            &fixture.owner_token,
            &fixture.token_mint.pubkey(),
            &fixture.owner.pubkey(),
        );
        create_token_account(
            &mut fixture.svm,
            &fixture.payer,
            &fixture.destination,
            &fixture.usdc_mint.pubkey(),
            &fixture.owner.pubkey(),
        );
        create_token_account(
            &mut fixture.svm,
            &fixture.payer,
            &fixture.other_usdc,
            &fixture.usdc_mint.pubkey(),
            &fixture.owner.pubkey(),
        );
        create_token_account(
            &mut fixture.svm,
            &fixture.payer,
            &fixture.treasury,
            &fixture.usdc_mint.pubkey(),
            &fixture.payer.pubkey(),
        );

        let ix = init_global_ix(&fixture);
        let result = send(&mut fixture.svm, &fixture.payer, &[&fixture.payer], &[ix]);
        assert!(result.is_ok(), "init_global failed: {result:?}");

        let ix = init_token_ix(&fixture);
        let result = send(&mut fixture.svm, &fixture.payer, &[&fixture.payer], &[ix]);
        assert!(result.is_ok(), "init_token failed: {result:?}");

        mint_to(
            &mut fixture.svm,
            &fixture.payer,
            &fixture.token_mint.pubkey(),
            &fixture.owner_token.pubkey(),
            OWNER_WIF,
        );
        mint_to(
            &mut fixture.svm,
            &fixture.payer,
            &fixture.usdc_mint.pubkey(),
            &fixture.test_pool_usdc,
            10_000 * USDC,
        );

        for index in 0..samples {
            let at = START_TIME - ((samples - 1 - index) as i64) * 30;
            let result = fixture.observe_at(at, START_SLOT + index as u64, HIGH, DEPTH);
            assert!(result.is_ok(), "seed observe failed: {result:?}");
        }
        fixture.set_clock(START_TIME, START_SLOT + samples as u64);
        fixture
    }

    fn new(samples: usize) -> Self {
        Self::new_with(samples, RouteKind::TestPool, Pubkey::default())
    }

    fn new_jupiter(samples: usize) -> Self {
        let mut fixture = Self::new_with(samples, RouteKind::Jupiter, mock_jupiter::id());
        let bytes = include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../target/deploy/mock_jupiter.so"
        ));
        fixture.svm.add_program(mock_jupiter::id(), bytes).unwrap();
        let mock_token_vault = Keypair::new();
        let mock_usdc_vault = Keypair::new();
        let (vault_authority, _) =
            Pubkey::find_program_address(&[b"vault"], &mock_jupiter::id());
        create_token_account(
            &mut fixture.svm,
            &fixture.payer,
            &mock_token_vault,
            &fixture.token_mint.pubkey(),
            &fixture.payer.pubkey(),
        );
        create_token_account(
            &mut fixture.svm,
            &fixture.payer,
            &mock_usdc_vault,
            &fixture.usdc_mint.pubkey(),
            &vault_authority,
        );
        mint_to(
            &mut fixture.svm,
            &fixture.payer,
            &fixture.usdc_mint.pubkey(),
            &mock_usdc_vault.pubkey(),
            10_000 * USDC,
        );
        fixture.mock_token_vault = mock_token_vault.pubkey();
        fixture.mock_usdc_vault = mock_usdc_vault.pubkey();
        fixture.mock_vault_authority = vault_authority;
        fixture
    }

    fn set_clock(&mut self, now: i64, slot: u64) {
        let mut clock: Clock = self.svm.get_sysvar();
        clock.unix_timestamp = now;
        clock.slot = slot;
        self.svm.set_sysvar(&clock);
        self.now = now;
        self.slot = slot;
    }

    fn set_time(&mut self, now: i64) {
        self.set_clock(now, self.slot);
    }

    fn observe_at(
        &mut self,
        at: i64,
        slot: u64,
        price: u64,
        depth: u64,
    ) -> litesvm::types::TransactionResult {
        self.set_clock(at, slot);
        let ix = observe_ix(self, price, depth);
        send(&mut self.svm, &self.payer, &[&self.payer], &[ix])
    }

    fn move_to(&mut self, price: u64) -> litesvm::types::TransactionResult {
        let start = self.now + 30;
        let start_slot = self.slot + 1;
        for index in 0..10 {
            let result = self.observe_at(
                start + index * 30,
                start_slot + index as u64,
                price,
                DEPTH,
            );
            if result.is_err() {
                return result;
            }
        }
        self.set_clock(start + 270, start_slot + 9);
        self.sync()
    }

    fn confirm(&mut self, price: u64) -> litesvm::types::TransactionResult {
        let at = self.now + 30;
        let slot = self.slot + 1;
        let result = self.observe_at(at, slot, price, DEPTH);
        if result.is_err() {
            return result;
        }
        self.sync()
    }

    fn sync(&mut self) -> litesvm::types::TransactionResult {
        let ix = sync_ix(self);
        send(&mut self.svm, &self.keeper, &[&self.keeper], &[ix])
    }

    fn approve_order(&mut self, amount: u64) {
        approve(
            &mut self.svm,
            &self.owner,
            &self.owner_token.pubkey(),
            &self.authority,
            amount,
        );
    }

    fn create(&mut self, amount: u64) -> litesvm::types::TransactionResult {
        self.create_with(amount, self.now + WEEK)
    }

    fn create_with(&mut self, amount: u64, expiry: i64) -> litesvm::types::TransactionResult {
        self.approve_order(amount);
        let ix = create_mandate_ix(self, amount, expiry);
        send(&mut self.svm, &self.owner, &[&self.owner], &[ix])
    }

    fn create_ok(&mut self, amount: u64) {
        let result = self.create(amount);
        assert!(result.is_ok(), "create failed: {result:?}");
    }

    fn revoke(&mut self) -> litesvm::types::TransactionResult {
        let ix = revoke_ix(self);
        send(&mut self.svm, &self.owner, &[&self.owner], &[ix])
    }

    fn expire(&mut self) -> litesvm::types::TransactionResult {
        let ix = expire_ix(self);
        send(&mut self.svm, &self.keeper, &[&self.keeper], &[ix])
    }

    fn exit(&mut self, mandate_id: u64, quote: u64) -> litesvm::types::TransactionResult {
        let ix = exit_ix(self, mandate_id, quote, self.destination.pubkey(), 0);
        send(&mut self.svm, &self.keeper, &[&self.keeper], &[ix])
    }

    fn exit_to(
        &mut self,
        mandate_id: u64,
        quote: u64,
        destination: Pubkey,
        trigger: u8,
    ) -> litesvm::types::TransactionResult {
        let ix = exit_ix(self, mandate_id, quote, destination, trigger);
        send(&mut self.svm, &self.keeper, &[&self.keeper], &[ix])
    }

    fn exit_jupiter(&mut self, mandate_id: u64) -> litesvm::types::TransactionResult {
        let destination = self.destination.pubkey();
        let treasury = self.treasury.pubkey();
        self.exit_jupiter_with(mandate_id, ORDER_WIF, NET, FEE, destination, treasury, mock_jupiter::id())
    }

    #[allow(clippy::too_many_arguments)]
    fn exit_jupiter_with(
        &mut self,
        mandate_id: u64,
        amount_in: u64,
        net_out: u64,
        fee_out: u64,
        route_destination: Pubkey,
        route_treasury: Pubkey,
        jupiter_program: Pubkey,
    ) -> litesvm::types::TransactionResult {
        let accounts = weir::accounts::ExecuteExit {
            caller: self.keeper.pubkey(),
            config: self.config,
            token_config: self.token_config,
            history: self.history,
            mandate: self.mandate,
            owner: self.owner.pubkey(),
            authority: self.authority,
            owner_token: self.owner_token.pubkey(),
            destination: self.destination.pubkey(),
            test_pool_token: self.test_pool_token,
            test_pool_usdc: self.test_pool_usdc,
            treasury: self.treasury.pubkey(),
            token_program: spl_token::ID,
        };
        let mut metas = accounts.to_account_metas(None);
        metas.push(AccountMeta::new_readonly(jupiter_program, false));
        metas.push(AccountMeta::new_readonly(self.authority, false));
        metas.push(AccountMeta::new(self.owner_token.pubkey(), false));
        metas.push(AccountMeta::new(self.mock_token_vault, false));
        metas.push(AccountMeta::new(route_destination, false));
        metas.push(AccountMeta::new(self.mock_usdc_vault, false));
        metas.push(AccountMeta::new(route_treasury, false));
        metas.push(AccountMeta::new_readonly(self.mock_vault_authority, false));
        metas.push(AccountMeta::new_readonly(spl_token::ID, false));
        let route_data = mock_jupiter::instruction::Swap {
            amount_in,
            net_out,
            fee_out,
        }
        .data();
        let ix = Instruction {
            program_id: weir::id(),
            accounts: metas,
            data: weir::instruction::ExecuteExit {
                mandate_id,
                quoted_usdc_out: 0,
                trigger: 0,
                route_data,
            }
            .data(),
        };
        send(&mut self.svm, &self.keeper, &[&self.keeper], &[ix])
    }

    fn close(&mut self) -> litesvm::types::TransactionResult {
        let ix = close_ix(self);
        send(&mut self.svm, &self.owner, &[&self.owner], &[ix])
    }

    fn read_mandate(&self) -> Option<Mandate> {
        self.svm.get_account(&self.mandate).map(|account| {
            let mut data: &[u8] = &account.data;
            Mandate::try_deserialize(&mut data).expect("mandate must deserialize")
        })
    }

    fn read_history(&self) -> PriceHistory {
        let account = self.svm.get_account(&self.history).expect("history exists");
        let size = std::mem::size_of::<PriceHistory>();
        *bytemuck::from_bytes::<PriceHistory>(&account.data[8..8 + size])
    }

    fn trigger_and_confirm(&mut self, price: u64) {
        let moved = self.move_to(price);
        assert!(moved.is_ok(), "move failed: {moved:?}");
        let confirmed = self.confirm(price);
        assert!(confirmed.is_ok(), "confirm failed: {confirmed:?}");
    }
}

#[test]
fn initializes_global_token_and_history() {
    let f = Fixture::new(10);
    let global: GlobalConfig = read_account(&f.svm, &f.config);
    assert_eq!(global.admin, f.payer.pubkey());
    assert_eq!(global.treasury, f.treasury.pubkey());
    assert_eq!(global.usdc_mint, f.usdc_mint.pubkey());
    assert_eq!(global.usdc_decimals, 6);
    assert_eq!(global.fee_bps, 50);
    assert!(!global.paused);

    let token_config: TokenConfig = read_account(&f.svm, &f.token_config);
    assert_eq!(token_config.mint, f.token_mint.pubkey());
    assert_eq!(token_config.token_decimals, 6);
    assert_eq!(token_config.primary, Source::Scripted);
    assert_eq!(token_config.cap_usdc, CAP_USDC);
    assert_eq!(token_config.depth_floor_usd, DEPTH_FLOOR);
    assert_eq!(token_config.test_pool_token, f.test_pool_token);
    assert_eq!(token_config.test_pool_usdc, f.test_pool_usdc);

    let history = f.read_history();
    assert_eq!(history.mint, f.token_mint.pubkey());
    assert_eq!(history.count, 10);
    assert_eq!(history.seq, 10);
    assert_eq!(history.twap_usd, HIGH);
    assert_eq!(history.twap_valid, 1);

    let pool_usdc = read_token(&f.svm, &f.test_pool_usdc);
    assert_eq!(pool_usdc.owner, f.config);
    assert_eq!(pool_usdc.mint, f.usdc_mint.pubkey());
    assert_eq!(pool_usdc.amount, 10_000 * USDC);
}

#[test]
fn rejects_token_init_from_non_admin() {
    let mut f = Fixture::new(10);
    let mint2 = Keypair::new();
    create_mint(&mut f.svm, &f.payer, &mint2, 6);
    let token_config = pda(&[TOKEN_SEED, mint2.pubkey().as_ref()]);
    let history = pda(&[HISTORY_SEED, mint2.pubkey().as_ref()]);
    let test_pool_token = pda(&[POOL_TOKEN_SEED, mint2.pubkey().as_ref()]);
    let test_pool_usdc = pda(&[POOL_USDC_SEED, mint2.pubkey().as_ref()]);
    let accounts = weir::accounts::InitializeTokenConfig {
        admin: f.owner.pubkey(),
        config: f.config,
        mint: mint2.pubkey(),
        usdc_mint: f.usdc_mint.pubkey(),
        token_config,
        history,
        test_pool_token,
        test_pool_usdc,
        token_program: spl_token::ID,
        system_program: system_program::ID,
    };
    let ix = Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::InitializeTokenConfig {
            params: params(&f),
        }
        .data(),
    };
    let result = send(&mut f.svm, &f.owner, &[&f.owner], &[ix]);
    assert!(result.is_err(), "non-admin token init must fail");
}

#[test]
fn creates_mandate_with_the_high() {
    let mut f = Fixture::new(10);
    let result = f.create(ORDER_WIF);
    assert!(result.is_ok(), "create failed: {result:?}");
    let mandate = f.read_mandate().expect("mandate exists");
    assert_eq!(mandate.owner, f.owner.pubkey());
    assert_eq!(mandate.token_mint, f.token_mint.pubkey());
    assert_eq!(mandate.owner_token, f.owner_token.pubkey());
    assert_eq!(mandate.destination, f.destination.pubkey());
    assert_eq!(mandate.amount, ORDER_WIF);
    assert_eq!(mandate.stop_bps, 2_000);
    assert_eq!(mandate.liquidity_drop_bps, 3_000);
    assert_eq!(mandate.slippage_bps, 500);
    assert_eq!(mandate.status, MandateStatus::Active);
    assert_eq!(mandate.high_twap_usd, HIGH);
    assert_eq!(mandate.sell_price_usd, SELL);
    assert_eq!(mandate.below_count, 0);

    let token = read_token(&f.svm, &f.owner_token.pubkey());
    assert_eq!(token.delegate, COption::Some(f.authority));
    assert_eq!(token.delegated_amount, ORDER_WIF);
}

#[test]
fn rejects_create_before_history_is_ready() {
    let mut f = Fixture::new(5);
    let result = f.create(ORDER_WIF);
    assert_custom_error(result, WeirError::HistoryNotReady);
}

#[test]
fn rejects_create_without_approval() {
    let mut f = Fixture::new(10);
    let ix = create_mandate_ix(&f, ORDER_WIF, f.now + WEEK);
    let result = send(&mut f.svm, &f.owner, &[&f.owner], &[ix]);
    assert_custom_error(result, WeirError::DelegateMissing);
}

#[test]
fn rejects_over_cap() {
    let mut f = Fixture::new(10);
    let result = f.create(5_000 * USDC);
    assert_custom_error(result, WeirError::AmountOverCap);
}

#[test]
fn rejects_stale_history_at_create() {
    let mut f = Fixture::new(10);
    f.set_time(START_TIME + MAX_AGE + 1);
    let result = f.create(ORDER_WIF);
    assert_custom_error(result, WeirError::HistoryStale);
}

#[test]
fn high_rises_and_does_not_fall() {
    let mut f = Fixture::new(10);
    let created = f.create(ORDER_WIF);
    assert!(created.is_ok(), "create failed: {created:?}");

    let rise = f.move_to(150_000_000);
    assert!(rise.is_ok(), "rise failed: {rise:?}");
    let mandate = f.read_mandate().expect("mandate");
    let risen = mandate.high_twap_usd;
    assert!(risen > HIGH, "the high did not rise: {risen}");
    assert!(risen <= 150_000_000, "the high is above the spot: {risen}");

    let fall = f.move_to(100_000_000);
    assert!(fall.is_ok(), "fall failed: {fall:?}");
    let mandate = f.read_mandate().expect("mandate");
    assert_eq!(mandate.high_twap_usd, risen);
}

#[test]
fn refuses_one_below_sample() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    let moved = f.move_to(DROP);
    assert!(moved.is_ok(), "move failed: {moved:?}");
    let mandate = f.read_mandate().expect("mandate");
    assert_eq!(mandate.below_count, 1);
    let result = f.exit(mandate.mandate_id, GROSS);
    assert_custom_error(result, WeirError::ConfirmationMissing);
}

#[test]
fn refuses_two_samples_inside_thirty_seconds() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    let moved = f.move_to(DROP);
    assert!(moved.is_ok(), "move failed: {moved:?}");
    let at = f.now + 10;
    let slot = f.slot + 1;
    let observed = f.observe_at(at, slot, DROP, DEPTH);
    assert!(observed.is_ok(), "observe failed: {observed:?}");
    let synced = f.sync();
    assert!(synced.is_ok(), "sync failed: {synced:?}");
    let mandate = f.read_mandate().expect("mandate");
    assert_eq!(mandate.below_count, 1);
    let result = f.exit(mandate.mandate_id, GROSS);
    assert_custom_error(result, WeirError::ConfirmationMissing);
}

#[test]
fn confirms_after_thirty_seconds_and_exits() {
    let mut f = Fixture::new(10);
    let created = f.create(ORDER_WIF);
    assert!(created.is_ok(), "create failed: {created:?}");
    f.trigger_and_confirm(DROP);
    let mandate = f.read_mandate().expect("mandate");
    assert_eq!(mandate.below_count, 2);
    let id = mandate.mandate_id;

    let result = f.exit(id, GROSS);
    assert!(result.is_ok(), "exit failed: {result:?}");

    let mandate = f.read_mandate().expect("mandate");
    assert_eq!(mandate.status, MandateStatus::Exited);
    assert_eq!(mandate.usdc_out, NET);
    assert_eq!(mandate.fee_usdc, FEE);
    assert_eq!(mandate.exit_twap_usd, DROP);
    assert_eq!(mandate.sell_price_usd, SELL);

    let destination = read_token(&f.svm, &f.destination.pubkey());
    assert_eq!(destination.amount, NET);
    let treasury = read_token(&f.svm, &f.treasury.pubkey());
    assert_eq!(treasury.amount, FEE);
    let pool_usdc = read_token(&f.svm, &f.test_pool_usdc);
    assert_eq!(pool_usdc.amount, 10_000 * USDC - GROSS);
    let owner_token = read_token(&f.svm, &f.owner_token.pubkey());
    assert_eq!(owner_token.amount, OWNER_WIF - ORDER_WIF);
    let pool_token = read_token(&f.svm, &f.test_pool_token);
    assert_eq!(pool_token.amount, ORDER_WIF);
}

#[test]
fn refuses_a_quote_below_the_net_floor() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let mandate = f.read_mandate().expect("mandate");
    let result = f.exit(mandate.mandate_id, FLOOR - 1);
    assert_custom_error(result, WeirError::FloorNotMet);
    let mandate = f.read_mandate().expect("mandate");
    assert_eq!(mandate.status, MandateStatus::Active);
}

#[test]
fn refuses_wrong_destination() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let mandate = f.read_mandate().expect("mandate");
    let result = f.exit_to(
        mandate.mandate_id,
        GROSS,
        f.other_usdc.pubkey(),
        0,
    );
    assert_custom_error(result, WeirError::WrongDestination);
}

#[test]
fn refuses_the_depth_trigger_without_a_depth_drop() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let mandate = f.read_mandate().expect("mandate");
    let result = f.exit_to(mandate.mandate_id, GROSS, f.destination.pubkey(), 1);
    assert_custom_error(result, WeirError::ConfirmationMissing);
}

#[test]
fn rejects_scripted_observe_from_non_admin() {
    let mut f = Fixture::new(10);
    let accounts = weir::accounts::ObservePrice {
        payer: f.keeper.pubkey(),
        config: f.config,
        token_config: f.token_config,
        history: f.history,
    };
    let ix = Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::ObservePrice {
            scripted_price_usd: HIGH,
            scripted_depth_usd: DEPTH,
        }
        .data(),
    };
    let result = send(&mut f.svm, &f.keeper, &[&f.keeper], &[ix]);
    assert_custom_error(result, WeirError::Unauthorized);
}

#[test]
fn revoke_removes_the_delegate() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    let result = f.revoke();
    assert!(result.is_ok(), "revoke failed: {result:?}");
    let token = read_token(&f.svm, &f.owner_token.pubkey());
    assert!(token.delegate.is_none());
    let mandate = f.read_mandate().expect("mandate");
    assert_eq!(mandate.status, MandateStatus::Revoked);
}

#[test]
fn expiry_sets_the_status() {
    let mut f = Fixture::new(10);
    let result = f.create_with(ORDER_WIF, START_TIME + 100);
    assert!(result.is_ok(), "create failed: {result:?}");
    f.set_time(START_TIME + 200);
    let result = f.expire();
    assert!(result.is_ok(), "expire failed: {result:?}");
    let mandate = f.read_mandate().expect("mandate");
    assert_eq!(mandate.status, MandateStatus::Expired);
}

#[test]
fn closes_after_exit_and_clears_the_delegate() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let id = f.read_mandate().expect("mandate").mandate_id;
    let result = f.exit(id, GROSS);
    assert!(result.is_ok(), "exit failed: {result:?}");
    let result = f.close();
    assert!(result.is_ok(), "close failed: {result:?}");
    assert!(f.svm.get_account(&f.mandate).is_none());
    let token = read_token(&f.svm, &f.owner_token.pubkey());
    assert!(token.delegate.is_none());
}
#[test]
fn exits_through_the_jupiter_route_and_splits_the_fee() {
    let mut f = Fixture::new_jupiter(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let mandate = f.read_mandate().expect("mandate");
    let result = f.exit_jupiter(mandate.mandate_id);
    assert!(result.is_ok(), "jupiter exit failed: {result:?}");

    let mandate = f.read_mandate().expect("mandate");
    assert_eq!(mandate.status, MandateStatus::Exited);
    assert_eq!(mandate.usdc_out, NET);
    assert_eq!(mandate.fee_usdc, FEE);
    assert_eq!(mandate.sell_price_usd, SELL);

    let destination = read_token(&f.svm, &f.destination.pubkey());
    assert_eq!(destination.amount, NET);
    let treasury = read_token(&f.svm, &f.treasury.pubkey());
    assert_eq!(treasury.amount, FEE);
    let mock_usdc = read_token(&f.svm, &f.mock_usdc_vault);
    assert_eq!(mock_usdc.amount, 10_000 * USDC - GROSS);
    let mock_token = read_token(&f.svm, &f.mock_token_vault);
    assert_eq!(mock_token.amount, ORDER_WIF);
    let owner_token = read_token(&f.svm, &f.owner_token.pubkey());
    assert_eq!(owner_token.amount, OWNER_WIF - ORDER_WIF);
    let test_pool_usdc = read_token(&f.svm, &f.test_pool_usdc);
    assert_eq!(test_pool_usdc.amount, 10_000 * USDC);
}

#[test]
fn refuses_a_jupiter_route_that_pays_the_output_elsewhere() {
    let mut f = Fixture::new_jupiter(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let id = f.read_mandate().expect("mandate").mandate_id;
    let other = f.other_usdc.pubkey();
    let treasury = f.treasury.pubkey();
    let result = f.exit_jupiter_with(
        id,
        ORDER_WIF,
        NET,
        FEE,
        other,
        treasury,
        mock_jupiter::id(),
    );
    assert_custom_error(result, WeirError::FloorNotMet);
    assert_eq!(
        f.read_mandate().expect("mandate").status,
        MandateStatus::Active
    );
}

#[test]
fn refuses_a_jupiter_route_below_the_floor() {
    let mut f = Fixture::new_jupiter(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let id = f.read_mandate().expect("mandate").mandate_id;
    let net = FLOOR - 1;
    let fee = net / 199;
    let destination = f.destination.pubkey();
    let treasury = f.treasury.pubkey();
    let result = f.exit_jupiter_with(
        id,
        ORDER_WIF,
        net,
        fee,
        destination,
        treasury,
        mock_jupiter::id(),
    );
    assert_custom_error(result, WeirError::FloorNotMet);
}

#[test]
fn refuses_a_jupiter_route_that_moves_more_than_the_order() {
    let mut f = Fixture::new_jupiter(10);
    f.create_ok(ORDER_WIF);
    f.approve_order(ORDER_WIF * 4);
    f.trigger_and_confirm(DROP);
    let id = f.read_mandate().expect("mandate").mandate_id;
    let destination = f.destination.pubkey();
    let treasury = f.treasury.pubkey();
    let result = f.exit_jupiter_with(
        id,
        ORDER_WIF * 4,
        NET * 4,
        FEE * 4,
        destination,
        treasury,
        mock_jupiter::id(),
    );
    assert_custom_error(result, WeirError::InvalidAmount);
}

#[test]
fn refuses_a_jupiter_route_with_the_wrong_fee() {
    let mut f = Fixture::new_jupiter(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let id = f.read_mandate().expect("mandate").mandate_id;
    let destination = f.destination.pubkey();
    let treasury = f.treasury.pubkey();
    let result = f.exit_jupiter_with(
        id,
        ORDER_WIF,
        NET,
        FEE + 1,
        destination,
        treasury,
        mock_jupiter::id(),
    );
    assert_custom_error(result, WeirError::FeeMismatch);
}

#[test]
fn refuses_a_jupiter_route_that_pays_the_fee_elsewhere() {
    let mut f = Fixture::new_jupiter(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let id = f.read_mandate().expect("mandate").mandate_id;
    let destination = f.destination.pubkey();
    let other = f.other_usdc.pubkey();
    let result = f.exit_jupiter_with(
        id,
        ORDER_WIF,
        NET,
        FEE,
        destination,
        other,
        mock_jupiter::id(),
    );
    assert_custom_error(result, WeirError::FeeMismatch);
}

#[test]
fn refuses_a_jupiter_route_with_the_wrong_program() {
    let mut f = Fixture::new_jupiter(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let id = f.read_mandate().expect("mandate").mandate_id;
    let destination = f.destination.pubkey();
    let treasury = f.treasury.pubkey();
    let wrong = Pubkey::new_unique();
    let result = f.exit_jupiter_with(
        id,
        ORDER_WIF,
        NET,
        FEE,
        destination,
        treasury,
        wrong,
    );
    assert_custom_error(result, WeirError::RouteMismatch);
}

#[test]
fn refuses_a_delegate_allowance_below_the_order() {
    let mut f = Fixture::new(10);
    approve(
        &mut f.svm,
        &f.owner,
        &f.owner_token.pubkey(),
        &f.authority,
        ORDER_WIF - 1,
    );
    let ix = create_mandate_ix(&f, ORDER_WIF, f.now + WEEK);
    let result = send(&mut f.svm, &f.owner, &[&f.owner], &[ix]);
    assert_custom_error(result, WeirError::DelegateAmountTooLow);
}

#[test]
fn refuses_an_exit_after_the_delegate_is_revoked() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let revoke = spl_token::instruction::revoke(
        &spl_token::ID,
        &f.owner_token.pubkey(),
        &f.owner.pubkey(),
        &[],
    )
    .unwrap();
    let result = send(&mut f.svm, &f.owner, &[&f.owner], &[revoke]);
    assert!(result.is_ok(), "token revoke failed: {result:?}");
    let id = f.read_mandate().expect("mandate").mandate_id;
    let result = f.exit(id, GROSS);
    assert_custom_error(result, WeirError::DelegateMissing);
}

#[test]
fn refuses_a_second_token_account_as_the_source() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let other_token = Keypair::new();
    create_token_account(
        &mut f.svm,
        &f.payer,
        &other_token,
        &f.token_mint.pubkey(),
        &f.owner.pubkey(),
    );
    let id = f.read_mandate().expect("mandate").mandate_id;
    let accounts = weir::accounts::ExecuteExit {
        caller: f.keeper.pubkey(),
        config: f.config,
        token_config: f.token_config,
        history: f.history,
        mandate: f.mandate,
        owner: f.owner.pubkey(),
        authority: f.authority,
        owner_token: other_token.pubkey(),
        destination: f.destination.pubkey(),
        test_pool_token: f.test_pool_token,
        test_pool_usdc: f.test_pool_usdc,
        treasury: f.treasury.pubkey(),
        token_program: spl_token::ID,
    };
    let ix = Instruction {
        program_id: weir::id(),
        accounts: accounts.to_account_metas(None),
        data: weir::instruction::ExecuteExit {
            mandate_id: id,
            quoted_usdc_out: GROSS,
            trigger: 0,
            route_data: vec![],
        }
        .data(),
    };
    let result = send(&mut f.svm, &f.keeper, &[&f.keeper], &[ix]);
    assert_custom_error(result, WeirError::WrongTokenAccount);
}

#[test]
fn exits_on_the_depth_trigger() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    let start = f.now + 30;
    let start_slot = f.slot + 1;
    for index in 0..10 {
        let result = f.observe_at(
            start + index * 30,
            start_slot + index as u64,
            HIGH,
            DEPTH / 2,
        );
        assert!(result.is_ok(), "depth observe failed: {result:?}");
    }
    f.set_clock(start + 270, start_slot + 9);
    let result = f.sync();
    assert!(result.is_ok(), "first depth sync failed: {result:?}");
    let result = f.observe_at(start + 300, start_slot + 10, HIGH, DEPTH / 2);
    assert!(result.is_ok(), "confirm depth observe failed: {result:?}");
    let result = f.sync();
    assert!(result.is_ok(), "second depth sync failed: {result:?}");

    let mandate = f.read_mandate().expect("mandate");
    assert!(mandate.depth_below_count >= 2);
    let destination = f.destination.pubkey();
    let result = f.exit_to(mandate.mandate_id, GROSS, destination, 1);
    assert!(result.is_ok(), "depth exit failed: {result:?}");
    assert_eq!(
        f.read_mandate().expect("mandate").status,
        MandateStatus::Exited
    );
}

#[test]
fn resets_the_history_after_a_long_gap() {
    let mut f = Fixture::new(10);
    let result = f.observe_at(f.now + 121, f.slot + 20, HIGH, DEPTH);
    assert!(result.is_ok(), "gap observe failed: {result:?}");
    let result = f.create(ORDER_WIF);
    assert_custom_error(result, WeirError::HistoryNotReady);
}

#[test]
fn refuses_a_second_exit_after_a_success() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let id = f.read_mandate().expect("mandate").mandate_id;
    let result = f.exit(id, GROSS);
    assert!(result.is_ok(), "first exit failed: {result:?}");
    let result = f.exit(id, GROSS);
    assert_custom_error(result, WeirError::MandateNotActive);
}

#[test]
fn refuses_an_exit_after_expiry() {
    let mut f = Fixture::new(10);
    let expiry = f.now + 60;
    let result = f.create_with(ORDER_WIF, expiry);
    assert!(result.is_ok(), "create failed: {result:?}");
    f.set_clock(expiry + 1, f.slot + 1);
    let id = f.read_mandate().expect("mandate").mandate_id;
    let result = f.exit(id, GROSS);
    assert_custom_error(result, WeirError::MandateExpired);
}

#[test]
fn refuses_a_wrong_mandate_id() {
    let mut f = Fixture::new(10);
    f.create_ok(ORDER_WIF);
    f.trigger_and_confirm(DROP);
    let id = f.read_mandate().expect("mandate").mandate_id;
    let result = f.exit(id + 1, GROSS);
    assert_custom_error(result, WeirError::MandateIdMismatch);
}
