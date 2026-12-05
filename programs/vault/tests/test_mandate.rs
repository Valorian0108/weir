use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{
            clock::Clock, instruction::Instruction, system_instruction, system_program,
        },
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    anchor_spl::token::{spl_token, TokenAccount},
    litesvm::LiteSVM,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    vault::error::VaultError,
};

const MINT_LEN: u64 = 82;
const TOKEN_ACCOUNT_LEN: u64 = 165;
const ACCOUNT_LAMPORTS: u64 = 10_000_000;
const ONE_TOKEN: u64 = 1_000_000;
const CAP: u64 = 1_000 * ONE_TOKEN;
const MANDATE_AMOUNT: u64 = 100 * ONE_TOKEN;
const EXPECTED_OUT: u64 = 100 * ONE_TOKEN;
const MIN_OUT: u64 = 95 * ONE_TOKEN;
const EXPIRY: i64 = 4_000_000_000;

struct Context {
    svm: LiteSVM,
    payer: Keypair,
    owner: Keypair,
    keeper: Keypair,
    token_mint: Keypair,
    usdc_mint: Keypair,
    owner_token: Keypair,
    destination: Keypair,
    pool_token: Keypair,
    pool_usdc: Keypair,
    config: Pubkey,
    mandate: Pubkey,
    authority: Pubkey,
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

fn read_token(svm: &LiteSVM, address: &Pubkey) -> TokenAccount {
    let account = svm.get_account(address).expect("token account must exist");
    let mut data: &[u8] = &account.data;
    TokenAccount::try_deserialize(&mut data).expect("token account must deserialize")
}

fn vault_error_code(error: VaultError) -> u32 {
    6000 + error as u32
}

fn clone_keypair(keypair: &Keypair) -> Keypair {
    Keypair::from_base58_string(&keypair.to_base58_string())
}

fn assert_custom_error(result: litesvm::types::TransactionResult, code: u32) {
    let failed = result.expect_err("expected a failed transaction");
    let debug = format!("{:?}", failed.err);
    assert!(
        debug.contains(&format!("Custom({code})")),
        "expected custom error {code}, got {debug}"
    );
}

fn setup_with_approval(approval: Option<u64>) -> Context {
    let payer = Keypair::new();
    let owner = Keypair::new();
    let keeper = Keypair::new();
    let token_mint = Keypair::new();
    let usdc_mint = Keypair::new();
    let owner_token = Keypair::new();
    let destination = Keypair::new();
    let pool_token = Keypair::new();
    let pool_usdc = Keypair::new();

    let program_id = vault::id();
    let config =
        Pubkey::find_program_address(&[vault::constants::CONFIG_SEED], &program_id).0;
    let mandate = Pubkey::find_program_address(
        &[
            vault::constants::MANDATE_SEED,
            owner.pubkey().as_ref(),
            token_mint.pubkey().as_ref(),
        ],
        &program_id,
    )
    .0;
    let authority = Pubkey::find_program_address(
        &[vault::constants::AUTHORITY_SEED, mandate.as_ref()],
        &program_id,
    )
    .0;

    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../target/deploy/vault.so"
    ));
    svm.add_program(program_id, bytes).unwrap();
    svm.airdrop(&payer.pubkey(), 10_000_000_000).unwrap();
    svm.airdrop(&owner.pubkey(), 1_000_000_000).unwrap();
    svm.airdrop(&keeper.pubkey(), 1_000_000_000).unwrap();

    create_mint(&mut svm, &payer, &token_mint, 6);
    create_mint(&mut svm, &payer, &usdc_mint, 6);
    create_token_account(
        &mut svm,
        &payer,
        &owner_token,
        &token_mint.pubkey(),
        &owner.pubkey(),
    );
    create_token_account(
        &mut svm,
        &payer,
        &destination,
        &usdc_mint.pubkey(),
        &owner.pubkey(),
    );
    create_token_account(&mut svm, &payer, &pool_token, &token_mint.pubkey(), &config);
    create_token_account(&mut svm, &payer, &pool_usdc, &usdc_mint.pubkey(), &config);

    mint_to(
        &mut svm,
        &payer,
        &token_mint.pubkey(),
        &owner_token.pubkey(),
        CAP,
    );
    mint_to(
        &mut svm,
        &payer,
        &usdc_mint.pubkey(),
        &pool_usdc.pubkey(),
        CAP,
    );
    if let Some(amount) = approval {
        approve(
            &mut svm,
            &owner,
            &owner_token.pubkey(),
            &authority,
            amount,
        );
    }

    let instruction = Instruction::new_with_bytes(
        program_id,
        &vault::instruction::InitializeConfig {
            token_mint: token_mint.pubkey(),
            usdc_mint: usdc_mint.pubkey(),
            pool_token: pool_token.pubkey(),
            pool_usdc: pool_usdc.pubkey(),
            keeper: keeper.pubkey(),
            cap_amount: CAP,
            mock_rate_numerator: 1,
            mock_rate_denominator: 1,
        }
        .data(),
        vault::accounts::InitializeConfig {
            admin: payer.pubkey(),
            config,
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    let result = send(&mut svm, &payer, &[&payer], &[instruction]);
    assert!(result.is_ok(), "initialize_config failed: {result:?}");

    Context {
        svm,
        payer,
        owner,
        keeper,
        token_mint,
        usdc_mint,
        owner_token,
        destination,
        pool_token,
        pool_usdc,
        config,
        mandate,
        authority,
    }
}

fn setup() -> Context {
    setup_with_approval(Some(MANDATE_AMOUNT))
}

fn create_mandate_with(
    ctx: &mut Context,
    owner_token: Pubkey,
    destination: Pubkey,
    amount: u64,
    expiry: i64,
) -> litesvm::types::TransactionResult {
    let instruction = Instruction::new_with_bytes(
        vault::id(),
        &vault::instruction::CreateMandate {
            amount,
            stop_bps: 2_000,
            liquidity_drop_bps: 3_000,
            slippage_bps: 500,
            expiry,
        }
        .data(),
        vault::accounts::CreateMandate {
            owner: ctx.owner.pubkey(),
            config: ctx.config,
            mandate: ctx.mandate,
            authority: ctx.authority,
            owner_token,
            destination,
            token_program: spl_token::ID,
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    send(&mut ctx.svm, &ctx.owner, &[&ctx.owner], &[instruction])
}

fn create_mandate(ctx: &mut Context) -> litesvm::types::TransactionResult {
    let owner_token = ctx.owner_token.pubkey();
    let destination = ctx.destination.pubkey();
    create_mandate_with(ctx, owner_token, destination, MANDATE_AMOUNT, EXPIRY)
}

fn execute_instruction(
    ctx: &Context,
    keeper: &Keypair,
    owner_token: Pubkey,
    pool_token: Pubkey,
    min_out: u64,
) -> Instruction {
    Instruction::new_with_bytes(
        vault::id(),
        &vault::instruction::ExecuteExit { min_out }.data(),
        vault::accounts::ExecuteExit {
            config: ctx.config,
            mandate: ctx.mandate,
            owner: ctx.owner.pubkey(),
            keeper: keeper.pubkey(),
            authority: ctx.authority,
            owner_token,
            destination: ctx.destination.pubkey(),
            pool_token,
            pool_usdc: ctx.pool_usdc.pubkey(),
            token_program: spl_token::ID,
        }
        .to_account_metas(None),
    )
}

fn execute_with_pool(
    ctx: &mut Context,
    keeper: &Keypair,
    owner_token: Pubkey,
    pool_token: Pubkey,
    min_out: u64,
) -> litesvm::types::TransactionResult {
    let instruction = execute_instruction(ctx, keeper, owner_token, pool_token, min_out);
    send(&mut ctx.svm, &ctx.payer, &[&ctx.payer, keeper], &[instruction])
}

fn execute(
    ctx: &mut Context,
    keeper: &Keypair,
    owner_token: Pubkey,
    min_out: u64,
) -> litesvm::types::TransactionResult {
    let pool_token = ctx.pool_token.pubkey();
    execute_with_pool(ctx, keeper, owner_token, pool_token, min_out)
}

fn execute_keeper_paid(
    ctx: &mut Context,
    keeper: &Keypair,
    owner_token: Pubkey,
    min_out: u64,
) -> litesvm::types::TransactionResult {
    let pool_token = ctx.pool_token.pubkey();
    let instruction = execute_instruction(ctx, keeper, owner_token, pool_token, min_out);
    send(&mut ctx.svm, keeper, &[keeper], &[instruction])
}

fn revoke_as(ctx: &mut Context, owner: &Keypair) -> litesvm::types::TransactionResult {
    let instruction = Instruction::new_with_bytes(
        vault::id(),
        &vault::instruction::Revoke {}.data(),
        vault::accounts::Revoke {
            mandate: ctx.mandate,
            owner: owner.pubkey(),
        }
        .to_account_metas(None),
    );
    send(&mut ctx.svm, owner, &[owner], &[instruction])
}

fn revoke(ctx: &mut Context) -> litesvm::types::TransactionResult {
    let owner = clone_keypair(&ctx.owner);
    revoke_as(ctx, &owner)
}

#[test]
fn test_initialize_config() {
    let ctx = setup();
    let account = ctx.svm.get_account(&ctx.config).expect("config must exist");
    let mut data: &[u8] = &account.data;
    let config = vault::state::Config::try_deserialize(&mut data).unwrap();
    assert_eq!(config.admin, ctx.payer.pubkey());
    assert_eq!(config.keeper, ctx.keeper.pubkey());
    assert_eq!(config.token_mint, ctx.token_mint.pubkey());
    assert_eq!(config.usdc_mint, ctx.usdc_mint.pubkey());
    assert_eq!(config.pool_token, ctx.pool_token.pubkey());
    assert_eq!(config.cap_amount, CAP);
}

#[test]
fn test_create_mandate_and_exit() {
    let mut ctx = setup();
    let result = create_mandate(&mut ctx);
    assert!(result.is_ok(), "create_mandate failed: {result:?}");

    let account = ctx.svm.get_account(&ctx.mandate).expect("mandate must exist");
    let mut data: &[u8] = &account.data;
    let mandate = vault::state::Mandate::try_deserialize(&mut data).unwrap();
    assert_eq!(mandate.status, vault::state::MandateStatus::Active);
    assert_eq!(mandate.owner_token, ctx.owner_token.pubkey());

    let keeper = clone_keypair(&ctx.keeper);
    let owner_token = ctx.owner_token.pubkey();
    let result = execute(&mut ctx, &keeper, owner_token, MIN_OUT);
    assert!(result.is_ok(), "execute_exit failed: {result:?}");

    assert_eq!(read_token(&ctx.svm, &ctx.owner_token.pubkey()).amount, 900 * ONE_TOKEN);
    assert_eq!(read_token(&ctx.svm, &ctx.pool_token.pubkey()).amount, 100 * ONE_TOKEN);
    assert_eq!(read_token(&ctx.svm, &ctx.destination.pubkey()).amount, EXPECTED_OUT);
    assert_eq!(read_token(&ctx.svm, &ctx.pool_usdc.pubkey()).amount, 900 * ONE_TOKEN);

    let account = ctx.svm.get_account(&ctx.mandate).expect("mandate must exist");
    let mut data: &[u8] = &account.data;
    let mandate = vault::state::Mandate::try_deserialize(&mut data).unwrap();
    assert_eq!(mandate.status, vault::state::MandateStatus::Exited);
}

#[test]
fn test_wrong_keeper_is_rejected() {
    let mut ctx = setup();
    assert!(create_mandate(&mut ctx).is_ok());
    let stranger = Keypair::new();
    ctx.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    let owner_token = ctx.owner_token.pubkey();
    let result = execute(&mut ctx, &stranger, owner_token, MIN_OUT);
    assert_custom_error(result, vault_error_code(VaultError::Unauthorized));
}

#[test]
fn test_low_min_out_is_rejected() {
    let mut ctx = setup();
    assert!(create_mandate(&mut ctx).is_ok());
    let keeper = clone_keypair(&ctx.keeper);
    let owner_token = ctx.owner_token.pubkey();
    let result = execute(&mut ctx, &keeper, owner_token, 90 * ONE_TOKEN);
    assert_custom_error(result, vault_error_code(VaultError::SlippageExceeded));
}

#[test]
fn test_wrong_owner_token_is_rejected() {
    let mut ctx = setup();
    assert!(create_mandate(&mut ctx).is_ok());
    let second = Keypair::new();
    create_token_account(
        &mut ctx.svm,
        &ctx.payer,
        &second,
        &ctx.token_mint.pubkey(),
        &ctx.owner.pubkey(),
    );
    let keeper = clone_keypair(&ctx.keeper);
    let second_pubkey = second.pubkey();
    let result = execute(&mut ctx, &keeper, second_pubkey, MIN_OUT);
    assert_custom_error(result, vault_error_code(VaultError::WrongTokenAccount));
}

#[test]
fn test_revoke_then_exit_is_rejected() {
    let mut ctx = setup();
    assert!(create_mandate(&mut ctx).is_ok());
    let result = revoke(&mut ctx);
    assert!(result.is_ok(), "revoke failed: {result:?}");
    let keeper = clone_keypair(&ctx.keeper);
    let owner_token = ctx.owner_token.pubkey();
    let result = execute(&mut ctx, &keeper, owner_token, MIN_OUT);
    assert_custom_error(result, vault_error_code(VaultError::MandateNotActive));
}

#[test]
fn test_amount_over_cap_is_rejected() {
    let mut ctx = setup();
    let owner_token = ctx.owner_token.pubkey();
    let destination = ctx.destination.pubkey();
    let result = create_mandate_with(&mut ctx, owner_token, destination, CAP + 1, EXPIRY);
    assert_custom_error(result, vault_error_code(VaultError::AmountOverCap));
}

#[test]
fn test_wrong_mint_is_rejected() {
    let mut ctx = setup();
    let other_mint = Keypair::new();
    create_mint(&mut ctx.svm, &ctx.payer, &other_mint, 6);
    let other_token = Keypair::new();
    create_token_account(
        &mut ctx.svm,
        &ctx.payer,
        &other_token,
        &other_mint.pubkey(),
        &ctx.owner.pubkey(),
    );
    approve(
        &mut ctx.svm,
        &ctx.owner,
        &other_token.pubkey(),
        &ctx.authority,
        MANDATE_AMOUNT,
    );
    let destination = ctx.destination.pubkey();
    let result = create_mandate_with(
        &mut ctx,
        other_token.pubkey(),
        destination,
        MANDATE_AMOUNT,
        EXPIRY,
    );
    assert_custom_error(result, vault_error_code(VaultError::WrongMint));
}

#[test]
fn test_wrong_destination_is_rejected() {
    let mut ctx = setup();
    let other_destination = Keypair::new();
    create_token_account(
        &mut ctx.svm,
        &ctx.payer,
        &other_destination,
        &ctx.usdc_mint.pubkey(),
        &ctx.payer.pubkey(),
    );
    let owner_token = ctx.owner_token.pubkey();
    let result = create_mandate_with(
        &mut ctx,
        owner_token,
        other_destination.pubkey(),
        MANDATE_AMOUNT,
        EXPIRY,
    );
    assert_custom_error(result, vault_error_code(VaultError::WrongDestination));
}

#[test]
fn test_missing_delegate_is_rejected() {
    let mut ctx = setup_with_approval(None);
    let result = create_mandate(&mut ctx);
    assert_custom_error(result, vault_error_code(VaultError::DelegateMissing));
}

#[test]
fn test_delegate_amount_low_is_rejected() {
    let mut ctx = setup_with_approval(Some(50 * ONE_TOKEN));
    let result = create_mandate(&mut ctx);
    assert_custom_error(result, vault_error_code(VaultError::DelegateAmountTooLow));
}

#[test]
fn test_expired_create_is_rejected() {
    let mut ctx = setup();
    let owner_token = ctx.owner_token.pubkey();
    let destination = ctx.destination.pubkey();
    let result = create_mandate_with(&mut ctx, owner_token, destination, MANDATE_AMOUNT, -1);
    assert_custom_error(result, vault_error_code(VaultError::InvalidExpiry));
}

#[test]
fn test_expired_execute_is_rejected() {
    let mut ctx = setup();
    assert!(create_mandate(&mut ctx).is_ok());
    let mut clock: Clock = ctx.svm.get_sysvar();
    clock.unix_timestamp = EXPIRY + 1;
    ctx.svm.set_sysvar(&clock);
    let keeper = clone_keypair(&ctx.keeper);
    let owner_token = ctx.owner_token.pubkey();
    let result = execute(&mut ctx, &keeper, owner_token, MIN_OUT);
    assert_custom_error(result, vault_error_code(VaultError::MandateExpired));
}

#[test]
fn test_replay_is_rejected() {
    let mut ctx = setup();
    assert!(create_mandate(&mut ctx).is_ok());
    let keeper = clone_keypair(&ctx.keeper);
    let owner_token = ctx.owner_token.pubkey();
    assert!(execute(&mut ctx, &keeper, owner_token, MIN_OUT).is_ok());
    let result = execute_keeper_paid(&mut ctx, &keeper, owner_token, MIN_OUT);
    assert_custom_error(result, vault_error_code(VaultError::MandateNotActive));
}

#[test]
fn test_wrong_pool_is_rejected() {
    let mut ctx = setup();
    assert!(create_mandate(&mut ctx).is_ok());
    let other_pool = Keypair::new();
    create_token_account(
        &mut ctx.svm,
        &ctx.payer,
        &other_pool,
        &ctx.token_mint.pubkey(),
        &ctx.config,
    );
    let keeper = clone_keypair(&ctx.keeper);
    let owner_token = ctx.owner_token.pubkey();
    let result = execute_with_pool(
        &mut ctx,
        &keeper,
        owner_token,
        other_pool.pubkey(),
        MIN_OUT,
    );
    assert_custom_error(result, vault_error_code(VaultError::InvalidPool));
}

#[test]
fn test_non_owner_revoke_is_rejected() {
    let mut ctx = setup();
    assert!(create_mandate(&mut ctx).is_ok());
    let stranger = Keypair::new();
    ctx.svm.airdrop(&stranger.pubkey(), 1_000_000_000).unwrap();
    let result = revoke_as(&mut ctx, &stranger);
    let failed = result.expect_err("a non-owner revoke must fail");
    let debug = format!("{:?}", failed.err);
    assert!(
        debug.contains("Custom(2006)"),
        "expected ConstraintSeeds (2006), got {debug}"
    );
}