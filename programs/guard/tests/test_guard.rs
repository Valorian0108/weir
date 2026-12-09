use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{
            clock::Clock,
            instruction::Instruction,
            program_option::COption,
            system_instruction,
            system_program,
        },
        AccountDeserialize,
        InstructionData,
        ToAccountMetas,
    },
    anchor_spl::token::{spl_token, TokenAccount},
    guard::{
        constants::{
            AUTHORITY_SEED, GLOBAL_SEED, MANDATE_SEED, POOL_TOKEN_SEED, POOL_USDC_SEED,
            PRICE_SEED, TOKEN_SEED,
        },
        error::GuardError,
        state::{GlobalConfig, Mandate, MandateStatus, TokenConfig},
    },
    litesvm::LiteSVM,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

const MINT_LEN: u64 = 82;
const TOKEN_ACCOUNT_LEN: u64 = 165;
const ACCOUNT_LAMPORTS: u64 = 10_000_000;
const USDC: u64 = 1_000_000;
const CAP_USDC: u64 = 1_000 * USDC;
const MAX_AGE: i64 = 60;
const WIF_PRICE: i64 = 12_360_000;
const EXPONENT: i32 = -8;
const START_TIME: i64 = 1_700_000_000;
const START_SLOT: u64 = 100;
const WEEK: i64 = 7 * 24 * 3_600;
const OWNER_WIF: u64 = 100_000 * USDC;
const ORDER_WIF: u64 = 5_000 * USDC;
const EXPECTED_USDC: u64 = 618 * USDC;

struct Fixture {
    svm: LiteSVM,
    payer: Keypair,
    owner: Keypair,
    keeper: Keypair,
    token_mint: Keypair,
    usdc_mint: Keypair,
    owner_token: Keypair,
    destination: Keypair,
    other_token: Keypair,
    other_usdc: Keypair,
    config: Pubkey,
    token_config: Pubkey,
    price: Pubkey,
    pool_token: Pubkey,
    pool_usdc: Pubkey,
    mandate: Pubkey,
    authority: Pubkey,
    now: i64,
    slot: u64,
}

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &guard::id()).0
}

fn send(
    svm: &mut LiteSVM,
    payer: &Keypair,
    signers: &[&Keypair],
    instructions: &[Instruction],
) -> litesvm::types::TransactionResult {
    let blockhash = svm.latest_blockhash();
    let message = Message::new_with_blockhash(instructions, Some(&payer.pubkey()), &blockhash);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(message), signers).unwrap();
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
    approve_with_payer(svm, owner, owner, source, delegate, amount);
}

fn approve_with_payer(
    svm: &mut LiteSVM,
    fee_payer: &Keypair,
    owner: &Keypair,
    source: &Pubkey,
    delegate: &Pubkey,
    amount: u64,
) {
    let instruction = spl_token::instruction::approve(
        &spl_token::ID,
        source,
        delegate,
        &owner.pubkey(),
        &[],
        amount,
    )
    .unwrap();
    let mut signers: Vec<&Keypair> = vec![owner];
    if fee_payer.pubkey() != owner.pubkey() {
        signers.push(fee_payer);
    }
    let result = send(svm, fee_payer, &signers, &[instruction]);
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

fn assert_custom_error(result: litesvm::types::TransactionResult, expected: GuardError) {
    let failed = result.expect_err("expected a failed transaction");
    let code = 6000 + expected as u32;
    let debug = format!("{:?}", failed.err);
    assert!(
        debug.contains(&format!("Custom({code})")),
        "expected {expected:?} ({code}), got {debug}"
    );
}

fn init_global_ix(f: &Fixture) -> Instruction {
    let accounts = guard::accounts::InitializeGlobalConfig {
        admin: f.payer.pubkey(),
        config: f.config,
        usdc_mint: f.usdc_mint.pubkey(),
        system_program: system_program::ID,
    };
    Instruction {
        program_id: guard::id(),
        accounts: accounts.to_account_metas(None),
        data: guard::instruction::InitializeGlobalConfig {
            keeper: f.keeper.pubkey(),
        }
        .data(),
    }
}

fn init_token_ix(f: &Fixture, admin: Pubkey, mint: Pubkey) -> Instruction {
    let token_config = pda(&[TOKEN_SEED, mint.as_ref()]);
    let price = pda(&[PRICE_SEED, mint.as_ref()]);
    let pool_token = pda(&[POOL_TOKEN_SEED, mint.as_ref()]);
    let pool_usdc = pda(&[POOL_USDC_SEED, mint.as_ref()]);
    let accounts = guard::accounts::InitializeTokenConfig {
        admin,
        config: f.config,
        mint,
        usdc_mint: f.usdc_mint.pubkey(),
        token_config,
        price,
        pool_token,
        pool_usdc,
        token_program: spl_token::ID,
        system_program: system_program::ID,
    };
    Instruction {
        program_id: guard::id(),
        accounts: accounts.to_account_metas(None),
        data: guard::instruction::InitializeTokenConfig {
            cap_usdc: CAP_USDC,
            max_price_age: MAX_AGE,
        }
        .data(),
    }
}

fn create_mandate_ix(f: &Fixture, amount: u64, expiry: i64) -> Instruction {
    let accounts = guard::accounts::CreateMandate {
        owner: f.owner.pubkey(),
        config: f.config,
        mint: f.token_mint.pubkey(),
        token_config: f.token_config,
        price: f.price,
        mandate: f.mandate,
        authority: f.authority,
        owner_token: f.owner_token.pubkey(),
        destination: f.destination.pubkey(),
        token_program: spl_token::ID,
        system_program: system_program::ID,
    };
    Instruction {
        program_id: guard::id(),
        accounts: accounts.to_account_metas(None),
        data: guard::instruction::CreateMandate {
            amount,
            stop_bps: 2_000,
            liquidity_drop_bps: 3_000,
            slippage_bps: 500,
            expiry,
        }
        .data(),
    }
}

fn update_price_ix(f: &Fixture, keeper: Pubkey, price: i64, exponent: i32, publish_time: i64) -> Instruction {
    let accounts = guard::accounts::UpdatePrice {
        keeper,
        config: f.config,
        token_config: f.token_config,
        price: f.price,
    };
    Instruction {
        program_id: guard::id(),
        accounts: accounts.to_account_metas(None),
        data: guard::instruction::UpdatePrice {
            price,
            exponent,
            publish_time,
        }
        .data(),
    }
}

fn execute_exit_ix(
    f: &Fixture,
    keeper: Pubkey,
    mandate_id: u64,
    quoted_usdc_out: u64,
    trigger_price: i64,
    owner_token: Pubkey,
    destination: Pubkey,
    pool_token: Pubkey,
) -> Instruction {
    let accounts = guard::accounts::ExecuteExit {
        keeper,
        config: f.config,
        token_config: f.token_config,
        price: f.price,
        mandate: f.mandate,
        owner: f.owner.pubkey(),
        authority: f.authority,
        owner_token,
        destination,
        pool_token,
        pool_usdc: f.pool_usdc,
        token_program: spl_token::ID,
    };
    Instruction {
        program_id: guard::id(),
        accounts: accounts.to_account_metas(None),
        data: guard::instruction::ExecuteExit {
            mandate_id,
            quoted_usdc_out,
            trigger_price,
        }
        .data(),
    }
}

fn revoke_ix(f: &Fixture) -> Instruction {
    let accounts = guard::accounts::Revoke {
        owner: f.owner.pubkey(),
        mandate: f.mandate,
        owner_token: f.owner_token.pubkey(),
        token_program: spl_token::ID,
    };
    Instruction {
        program_id: guard::id(),
        accounts: accounts.to_account_metas(None),
        data: guard::instruction::Revoke {}.data(),
    }
}

fn close_mandate_ix(f: &Fixture) -> Instruction {
    let accounts = guard::accounts::CloseMandate {
        owner: f.owner.pubkey(),
        mandate: f.mandate,
    };
    Instruction {
        program_id: guard::id(),
        accounts: accounts.to_account_metas(None),
        data: guard::instruction::CloseMandate {}.data(),
    }
}

impl Fixture {
    fn new(pool_funding: u64) -> Self {
        let payer = Keypair::new();
        let owner = Keypair::new();
        let keeper = Keypair::new();
        let token_mint = Keypair::new();
        let usdc_mint = Keypair::new();
        let owner_token = Keypair::new();
        let destination = Keypair::new();
        let other_token = Keypair::new();
        let other_usdc = Keypair::new();

        let config = pda(&[GLOBAL_SEED]);
        let token_config = pda(&[TOKEN_SEED, token_mint.pubkey().as_ref()]);
        let price = pda(&[PRICE_SEED, token_mint.pubkey().as_ref()]);
        let pool_token = pda(&[POOL_TOKEN_SEED, token_mint.pubkey().as_ref()]);
        let pool_usdc = pda(&[POOL_USDC_SEED, token_mint.pubkey().as_ref()]);
        let mandate = pda(&[
            MANDATE_SEED,
            owner.pubkey().as_ref(),
            token_mint.pubkey().as_ref(),
        ]);
        let authority = pda(&[AUTHORITY_SEED, mandate.as_ref()]);

        let mut svm = LiteSVM::new();
        let bytes = include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../target/deploy/guard.so"
        ));
        svm.add_program(guard::id(), bytes).unwrap();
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
            other_token,
            other_usdc,
            config,
            token_config,
            price,
            pool_token,
            pool_usdc,
            mandate,
            authority,
            now: START_TIME,
            slot: START_SLOT,
        };
        fixture.set_clock(START_TIME, START_SLOT);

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
            &fixture.other_token,
            &fixture.token_mint.pubkey(),
            &fixture.owner.pubkey(),
        );
        create_token_account(
            &mut fixture.svm,
            &fixture.payer,
            &fixture.other_usdc,
            &fixture.usdc_mint.pubkey(),
            &fixture.owner.pubkey(),
        );

        let ix = init_global_ix(&fixture);
        let result = send(&mut fixture.svm, &fixture.payer, &[&fixture.payer], &[ix]);
        assert!(result.is_ok(), "init_global failed: {result:?}");

        let ix = init_token_ix(&fixture, fixture.payer.pubkey(), fixture.token_mint.pubkey());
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
            &fixture.pool_usdc,
            pool_funding,
        );

        let ix = update_price_ix(
            &fixture,
            fixture.keeper.pubkey(),
            WIF_PRICE,
            EXPONENT,
            fixture.now,
        );
        let result = send(&mut fixture.svm, &fixture.keeper, &[&fixture.keeper], &[ix]);
        assert!(result.is_ok(), "update_price failed: {result:?}");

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

    fn set_slot(&mut self, slot: u64) {
        self.set_clock(self.now, slot);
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

    fn create_paid_by(
        &mut self,
        fee_payer: &Keypair,
        amount: u64,
    ) -> litesvm::types::TransactionResult {
        approve_with_payer(
            &mut self.svm,
            fee_payer,
            &self.owner,
            &self.owner_token.pubkey(),
            &self.authority,
            amount,
        );
        let ix = create_mandate_ix(self, amount, self.now + WEEK);
        send(&mut self.svm, fee_payer, &[fee_payer, &self.owner], &[ix])
    }

    fn update(&mut self, price: i64, exponent: i32, publish_time: i64) -> litesvm::types::TransactionResult {
        let ix = update_price_ix(self, self.keeper.pubkey(), price, exponent, publish_time);
        send(&mut self.svm, &self.keeper, &[&self.keeper], &[ix])
    }

    fn exit(&mut self, id: u64, quote: u64) -> litesvm::types::TransactionResult {
        let ix = execute_exit_ix(
            self,
            self.keeper.pubkey(),
            id,
            quote,
            WIF_PRICE,
            self.owner_token.pubkey(),
            self.destination.pubkey(),
            self.pool_token,
        );
        send(&mut self.svm, &self.keeper, &[&self.keeper], &[ix])
    }

    fn revoke(&mut self) -> litesvm::types::TransactionResult {
        let ix = revoke_ix(self);
        send(&mut self.svm, &self.owner, &[&self.owner], &[ix])
    }

    fn close(&mut self) -> litesvm::types::TransactionResult {
        let ix = close_mandate_ix(self);
        send(&mut self.svm, &self.owner, &[&self.owner], &[ix])
    }

    fn read_mandate(&self) -> Option<Mandate> {
        self.svm.get_account(&self.mandate).map(|account| {
            let mut data: &[u8] = &account.data;
            Mandate::try_deserialize(&mut data).expect("mandate must deserialize")
        })
    }
}

#[test]
fn initializes_global_and_token() {
    let f = Fixture::new(1_500 * USDC);
    let global: GlobalConfig = read_account(&f.svm, &f.config);
    assert_eq!(global.admin, f.payer.pubkey());
    assert_eq!(global.keeper, f.keeper.pubkey());
    assert_eq!(global.usdc_mint, f.usdc_mint.pubkey());
    assert_eq!(global.usdc_decimals, 6);

    let token_config: TokenConfig = read_account(&f.svm, &f.token_config);
    assert_eq!(token_config.mint, f.token_mint.pubkey());
    assert_eq!(token_config.pool_token, f.pool_token);
    assert_eq!(token_config.pool_usdc, f.pool_usdc);
    assert_eq!(token_config.price_account, f.price);
    assert_eq!(token_config.token_decimals, 6);
    assert_eq!(token_config.cap_usdc, CAP_USDC);
    assert_eq!(token_config.max_price_age, MAX_AGE);

    let pool_token = read_token(&f.svm, &f.pool_token);
    assert_eq!(pool_token.owner, f.config);
    assert_eq!(pool_token.mint, f.token_mint.pubkey());
    let pool_usdc = read_token(&f.svm, &f.pool_usdc);
    assert_eq!(pool_usdc.owner, f.config);
    assert_eq!(pool_usdc.mint, f.usdc_mint.pubkey());
    assert_eq!(pool_usdc.amount, 1_500 * USDC);
}

#[test]
fn rejects_non_admin_token_init() {
    let mut f = Fixture::new(1_500 * USDC);
    let mint2 = Keypair::new();
    create_mint(&mut f.svm, &f.payer, &mint2, 6);
    let ix = init_token_ix(&f, f.owner.pubkey(), mint2.pubkey());
    let result = send(&mut f.svm, &f.owner, &[&f.owner], &[ix]);
    assert!(result.is_err(), "non-admin token init must fail");
}

#[test]
fn creates_mandate_and_binds_permission() {
    let mut f = Fixture::new(1_500 * USDC);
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
    assert_eq!(mandate.mandate_id, START_SLOT);
    assert_eq!(mandate.status, MandateStatus::Active);

    let token = read_token(&f.svm, &f.owner_token.pubkey());
    assert_eq!(token.delegate, COption::Some(f.authority));
    assert_eq!(token.delegated_amount, ORDER_WIF);
}

#[test]
fn rejects_create_without_approval() {
    let mut f = Fixture::new(1_500 * USDC);
    let ix = create_mandate_ix(&f, ORDER_WIF, f.now + WEEK);
    let result = send(&mut f.svm, &f.owner, &[&f.owner], &[ix]);
    assert_custom_error(result, GuardError::DelegateMissing);
}

#[test]
fn rejects_low_approval() {
    let mut f = Fixture::new(1_500 * USDC);
    f.approve_order(100 * USDC);
    let ix = create_mandate_ix(&f, 200 * USDC, f.now + WEEK);
    let result = send(&mut f.svm, &f.owner, &[&f.owner], &[ix]);
    assert_custom_error(result, GuardError::DelegateAmountTooLow);
}

#[test]
fn rejects_over_cap() {
    let mut f = Fixture::new(1_500 * USDC);
    let result = f.create(10_000 * USDC);
    assert_custom_error(result, GuardError::AmountOverCap);
}

#[test]
fn rejects_stale_price_at_create() {
    let mut f = Fixture::new(1_500 * USDC);
    f.set_time(START_TIME + 301);
    let result = f.create(ORDER_WIF);
    assert_custom_error(result, GuardError::PriceStale);
}

#[test]
fn updates_price() {
    let mut f = Fixture::new(1_500 * USDC);
    let result = f.update(WIF_PRICE * 2, EXPONENT, f.now + 1);
    assert!(result.is_ok(), "update failed: {result:?}");
    let price: guard::state::PriceAccount = read_account(&f.svm, &f.price);
    assert_eq!(price.price, WIF_PRICE * 2);
    assert_eq!(price.exponent, EXPONENT);
    assert_eq!(price.publish_time, START_TIME + 1);
}

#[test]
fn rejects_price_from_non_keeper() {
    let mut f = Fixture::new(1_500 * USDC);
    let ix = update_price_ix(&f, f.owner.pubkey(), WIF_PRICE, EXPONENT, f.now);
    let result = send(&mut f.svm, &f.owner, &[&f.owner], &[ix]);
    assert_custom_error(result, GuardError::Unauthorized);
}

#[test]
fn rejects_absurd_price() {
    let mut f = Fixture::new(1_500 * USDC);
    let result = f.update(WIF_PRICE * 100, EXPONENT, f.now);
    assert_custom_error(result, GuardError::PriceInvalid);
}

#[test]
fn rejects_zero_price() {
    let mut f = Fixture::new(1_500 * USDC);
    let result = f.update(0, EXPONENT, f.now);
    assert_custom_error(result, GuardError::PriceInvalid);
}

#[test]
fn rejects_future_price() {
    let mut f = Fixture::new(1_500 * USDC);
    let result = f.update(WIF_PRICE, EXPONENT, f.now + 120);
    assert_custom_error(result, GuardError::PriceFuture);
}

#[test]
fn exits_at_the_price_and_pays_usdc() {
    let mut f = Fixture::new(1_500 * USDC);
    let result = f.create(ORDER_WIF);
    assert!(result.is_ok(), "create failed: {result:?}");
    let id = f.read_mandate().unwrap().mandate_id;

    let result = f.exit(id, EXPECTED_USDC);
    assert!(result.is_ok(), "exit failed: {result:?}");

    let mandate = f.read_mandate().unwrap();
    assert_eq!(mandate.status, MandateStatus::Exited);
    assert_eq!(mandate.usdc_out, EXPECTED_USDC);
    assert_eq!(mandate.exit_price, WIF_PRICE);

    let destination = read_token(&f.svm, &f.destination.pubkey());
    assert_eq!(destination.amount, EXPECTED_USDC);
    let pool_usdc = read_token(&f.svm, &f.pool_usdc);
    assert_eq!(pool_usdc.amount, 1_500 * USDC - EXPECTED_USDC);
    let owner_token = read_token(&f.svm, &f.owner_token.pubkey());
    assert_eq!(owner_token.amount, OWNER_WIF - ORDER_WIF);
    let pool_token = read_token(&f.svm, &f.pool_token);
    assert_eq!(pool_token.amount, ORDER_WIF);
}

#[test]
fn rejects_exit_from_non_keeper() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;
    let ix = execute_exit_ix(
        &f,
        f.owner.pubkey(),
        id,
        EXPECTED_USDC,
        WIF_PRICE,
        f.owner_token.pubkey(),
        f.destination.pubkey(),
        f.pool_token,
    );
    let result = send(&mut f.svm, &f.owner, &[&f.owner], &[ix]);
    assert_custom_error(result, GuardError::Unauthorized);
}

#[test]
fn rejects_low_quote() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;
    let result = f.exit(id, 500 * USDC);
    assert_custom_error(result, GuardError::SlippageExceeded);
}

#[test]
fn refuses_a_gap_below_the_trigger_floor() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;

    // The trigger is WIF_PRICE. The live price gaps 10 percent below it.
    let gap_price = WIF_PRICE * 90 / 100;
    let updated = f.update(gap_price, EXPONENT, f.now);
    assert!(updated.is_ok(), "update failed: {updated:?}");

    // The live quote is 5,000 * 0.11124 = 556.20 USDC. The old floor
    // from the live price would accept it; the trigger floor is 587.10.
    let ix = execute_exit_ix(
        &f,
        f.keeper.pubkey(),
        id,
        556_200_000,
        WIF_PRICE,
        f.owner_token.pubkey(),
        f.destination.pubkey(),
        f.pool_token,
    );
    let result = send(&mut f.svm, &f.keeper, &[&f.keeper], &[ix]);
    assert_custom_error(result, GuardError::SlippageExceeded);
}

#[test]
fn refuses_an_exit_above_the_trigger() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;

    let above = WIF_PRICE + 1_000_000;
    let updated = f.update(above, EXPONENT, f.now);
    assert!(updated.is_ok(), "update failed: {updated:?}");

    let ix = execute_exit_ix(
        &f,
        f.keeper.pubkey(),
        id,
        EXPECTED_USDC,
        WIF_PRICE,
        f.owner_token.pubkey(),
        f.destination.pubkey(),
        f.pool_token,
    );
    let result = send(&mut f.svm, &f.keeper, &[&f.keeper], &[ix]);
    assert_custom_error(result, GuardError::TriggerNotReached);
}

#[test]
fn refuses_an_invalid_trigger() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;

    let ix = execute_exit_ix(
        &f,
        f.keeper.pubkey(),
        id,
        EXPECTED_USDC,
        0,
        f.owner_token.pubkey(),
        f.destination.pubkey(),
        f.pool_token,
    );
    let result = send(&mut f.svm, &f.keeper, &[&f.keeper], &[ix]);
    assert_custom_error(result, GuardError::TriggerInvalid);

    let ix = execute_exit_ix(
        &f,
        f.keeper.pubkey(),
        id,
        EXPECTED_USDC,
        WIF_PRICE * 3,
        f.owner_token.pubkey(),
        f.destination.pubkey(),
        f.pool_token,
    );
    let result = send(&mut f.svm, &f.keeper, &[&f.keeper], &[ix]);
    assert_custom_error(result, GuardError::TriggerInvalid);
}

#[test]
fn rejects_insufficient_pool() {
    let mut f = Fixture::new(100 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;
    let result = f.exit(id, EXPECTED_USDC);
    assert_custom_error(result, GuardError::PoolInsufficient);
}

#[test]
fn rejects_wrong_owner_token() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;
    let ix = execute_exit_ix(
        &f,
        f.keeper.pubkey(),
        id,
        EXPECTED_USDC,
        WIF_PRICE,
        f.other_token.pubkey(),
        f.destination.pubkey(),
        f.pool_token,
    );
    let result = send(&mut f.svm, &f.keeper, &[&f.keeper], &[ix]);
    assert_custom_error(result, GuardError::WrongTokenAccount);
}

#[test]
fn rejects_wrong_destination() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;
    let ix = execute_exit_ix(
        &f,
        f.keeper.pubkey(),
        id,
        EXPECTED_USDC,
        WIF_PRICE,
        f.owner_token.pubkey(),
        f.other_usdc.pubkey(),
        f.pool_token,
    );
    let result = send(&mut f.svm, &f.keeper, &[&f.keeper], &[ix]);
    assert_custom_error(result, GuardError::WrongDestination);
}

#[test]
fn rejects_wrong_pool() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;
    let ix = execute_exit_ix(
        &f,
        f.keeper.pubkey(),
        id,
        EXPECTED_USDC,
        WIF_PRICE,
        f.owner_token.pubkey(),
        f.destination.pubkey(),
        f.other_token.pubkey(),
    );
    let result = send(&mut f.svm, &f.keeper, &[&f.keeper], &[ix]);
    assert_custom_error(result, GuardError::InvalidPool);
}

#[test]
fn rejects_wrong_mandate_id() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;
    let result = f.exit(id + 1, EXPECTED_USDC);
    assert_custom_error(result, GuardError::MandateIdMismatch);
}

#[test]
fn rejects_expired() {
    let mut f = Fixture::new(1_500 * USDC);
    let result = f.create_with(ORDER_WIF, START_TIME + 100);
    assert!(result.is_ok(), "create failed: {result:?}");
    let id = f.read_mandate().unwrap().mandate_id;
    f.set_time(START_TIME + 200);
    let result = f.exit(id, EXPECTED_USDC);
    assert_custom_error(result, GuardError::MandateExpired);
}

#[test]
fn rejects_stale_price_at_exit() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;
    f.set_time(START_TIME + 120);
    let result = f.exit(id, EXPECTED_USDC);
    assert_custom_error(result, GuardError::PriceStale);
}

#[test]
fn revoke_removes_delegate() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let result = f.revoke();
    assert!(result.is_ok(), "revoke failed: {result:?}");
    let token = read_token(&f.svm, &f.owner_token.pubkey());
    assert!(token.delegate.is_none());
    let mandate = f.read_mandate().unwrap();
    assert_eq!(mandate.status, MandateStatus::Revoked);
}

#[test]
fn rejects_exit_after_revoke() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;
    f.revoke();
    let result = f.exit(id, EXPECTED_USDC);
    assert_custom_error(result, GuardError::MandateNotActive);
}

#[test]
fn closes_after_exit() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let id = f.read_mandate().unwrap().mandate_id;
    f.exit(id, EXPECTED_USDC);
    let result = f.close();
    assert!(result.is_ok(), "close failed: {result:?}");
    assert!(f.svm.get_account(&f.mandate).is_none());
}

#[test]
fn reopens_and_rejects_stale_id() {
    let mut f = Fixture::new(1_500 * USDC);
    f.create(ORDER_WIF);
    let first = f.read_mandate().unwrap();
    let old_id = first.mandate_id;
    f.exit(old_id, EXPECTED_USDC);
    f.close();

    f.set_slot(START_SLOT + 1);
    let fee_payer = Keypair::new();
    f.svm
        .airdrop(&fee_payer.pubkey(), 1_000_000_000)
        .unwrap();
    let result = f.create_paid_by(&fee_payer, ORDER_WIF);
    assert!(result.is_ok(), "reopen failed: {result:?}");
    let second = f.read_mandate().unwrap();
    assert_eq!(second.mandate_id, START_SLOT + 1);

    let stale = f.exit(old_id, EXPECTED_USDC + 1);
    assert_custom_error(stale, GuardError::MandateIdMismatch);

    let fresh = f.exit(second.mandate_id, EXPECTED_USDC);
    assert!(fresh.is_ok(), "fresh exit failed: {fresh:?}");
    let destination = read_token(&f.svm, &f.destination.pubkey());
    assert_eq!(destination.amount, EXPECTED_USDC * 2);
}