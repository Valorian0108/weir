# TEST PLAN

**Status: draft. The program is compiling. These cases are the gate before any deploy.**

## The harness

- LiteSVM, following the Anchor 1.2.2 template.
- The program `.so` from `target/deploy/vault.so`.
- A payer keypair, airdropped in the test.
- The config PDA, two test mints (the protected token and the test USDC), the owner token account, the destination, the pool token account and the pool USDC account, the authority PDA.
- The owner approves the authority PDA as the SPL delegate for the amount.
- The mandate PDA.
- Each test builds the instruction with `Instruction::new_with_bytes` and sends a `VersionedTransaction`, following the template.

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

## Gaps found before the tests

These are real and must be fixed before the cases can pass.

1. **No keeper check.** `execute_exit` can be called by anyone. The design says the keeper is the caller. The config needs a `keeper` field, and `execute_exit` needs a `keeper: Signer` account checked against it. Otherwise an attacker can grief a user by triggering an early exit inside the slippage cap.
2. **The slippage cap is not enforced by the program.** The program checks `usdc_out >= min_out`, but `min_out` is supplied by the keeper. A malicious keeper can pass a low `min_out` and fill at a bad price. For the mock swap, the program must compute the expected output from the config rate and reject anything below `expected * (1 - mandate.slippage_bps / 10000)`. The `min_out` argument can remain as an extra floor.
3. **The mandate does not bind the owner token account.** It stores the mint and the owner, not the exact token account. `execute_exit` accepts any owner token account with the right mint and delegate. The mandate should store `owner_token: Pubkey` and check it. This prevents a different account with a different approval from being used.

## The order

1. Fix the three gaps above.
2. Compile.
3. Write the harness helpers: create mint, create token account, approve delegate, find PDAs.
4. Write cases 1 to 3 first: config, mandate, exit. Those are the happy path.
5. Add the failure cases one by one. Each failure must name its error code.
6. Only then move to the keeper and the devnet demo.

## The rule

A case is not passed because the transaction succeeded. It is passed when the state, the balances, the event and the error code are all checked. A failure case is not passed because the transaction failed; it is passed when it fails for the right reason. No silent failure.