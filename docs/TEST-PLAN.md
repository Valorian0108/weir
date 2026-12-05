# TEST PLAN

**Status: draft. The program is compiling. These cases are the gate before any deploy.**

## The harness

- LiteSVM, following the Anchor 1.2.2 template.
- The program `.so` from `target/deploy/vault.so`. The test loads it with `include_bytes!`.
- The host toolchain is 1.99.1. The template's 1.89 pin was stale against the LiteSVM dependency graph and failed the IDL step after the program itself built.
- A payer keypair, airdropped in the test.
- The config PDA, two test mints (the protected token and the test USDC), the owner token account, the destination, the pool token account and the pool USDC account, the authority PDA. The pool accounts are normal keypairs owned by the config PDA, and their addresses are stored in the config. The LiteSVM SPL Token program is built in.
- The owner approves the authority PDA as the SPL delegate for the amount.
- The mandate PDA.
- Each test builds the instruction with `Instruction::new_with_bytes` and sends a `VersionedTransaction`, following the template.

## Dependency note

- The fresh `Cargo.lock` resolved Solana 4.4.2 against LiteSVM 0.15 and failed inside `litesvm`. The template `Cargo.lock` is the known-good graph. Do not run `cargo update` without checking LiteSVM compatibility.
- The fallback if the template lock still fails: pin the LiteSVM/Solana versions or move the test to `solana-program-test` or a local validator.

## The cases

| # | Case | Expected |
| --- | --- | --- |
| 1 | Initialize the config | Config stored, admin set |
| 2 | Initialize the config with the same mint twice | Rejected, invalid config |
| 3 | Create a mandate with a valid delegate | Mandate stored, Active |
| 4 | Create a mandate with the wrong owner token | Rejected, wrong token owner |
| 5 | Create a mandate with the wrong mint | Rejected, wrong mint |
| 6 | Create a mandate above the cap | Rejected, amount over cap |
| 7 | Create a mandate with the wrong destination | Rejected, wrong destination |
| 8 | Create a mandate with no delegate | Rejected, delegate missing |
| 9 | Create a mandate with the delegated amount too low | Rejected, delegate amount too low |
| 10 | Create a mandate with an expiry in the past | Rejected, invalid expiry |
| 11 | Execute the exit as the keeper | Tokens move, USDC moves, status Exited, event |
| 12 | Execute the exit from a non-keeper | Rejected, unauthorized |
| 13 | Execute the exit after the expiry | Rejected, expired |
| 14 | Execute the exit after a revoke | Rejected, not active |
| 15 | Execute the exit twice | Second rejected, not active |
| 16 | Execute the exit with the wrong destination | Rejected, wrong destination |
| 17 | Execute the exit with the delegated amount too low | Rejected, delegate amount too low |
| 18 | Execute the exit with a slippage floor above the output | Rejected, slippage exceeded |
| 19 | Execute the exit with a low `min_out` but a mandate slippage cap | Rejected, the mandate cap is the bound |
| 20 | Revoke as the owner | Status Revoked |
| 21 | Revoke from a non-owner | Rejected, unauthorized |
| 22 | Execute after a revoke | Rejected, not active |

## Gaps found and fixed before the tests

1. **Keeper check.** `Config.keeper` is set at init; `execute_exit` requires a `keeper: Signer` and checks it. An unauthorized caller gets `Unauthorized`.
2. **Mandate slippage floor.** The program computes the expected output from the mock rate and requires `min_out >= expected_out * (10000 - slippage_bps) / 10000`, then `expected_out >= min_out`. A low keeper floor is rejected.
3. **Owner token binding.** `Mandate.owner_token` is stored at creation and checked at execution. A different token account is rejected with `WrongTokenAccount`.

## The first written tests

- `test_initialize_config`: the config stores the admin, keeper, mints, pool accounts and cap.
- `test_create_mandate_and_exit`: the happy path, with the balance and status checks.
- `test_wrong_keeper_is_rejected`: `Unauthorized`.
- `test_low_min_out_is_rejected`: `SlippageExceeded`.
- `test_wrong_owner_token_is_rejected`: `WrongTokenAccount`.
- `test_revoke_then_exit_is_rejected`: `MandateNotActive`.

## The order

1. Fix the three gaps above.
2. Compile.
3. Write the harness helpers: create mint, create token account, approve delegate, find PDAs.
4. Write cases 1 to 3 first: config, mandate, exit. Those are the happy path.
5. Add the failure cases one by one. Each failure must name its error code.
6. Only then move to the keeper and the devnet demo.

## The rule

A case is not passed because the transaction succeeded. It is passed when the state, the balances, the event and the error code are all checked. A failure case is not passed because the transaction failed; it is passed when it fails for the right reason. No silent failure.