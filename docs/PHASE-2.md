# PHASE 2

**Status: the mandate program is proven on LiteSVM. 6 of 6 tests pass. No deploy.**

## What is built

- `programs/vault`: the Anchor 1.2.2 program.
- `Config`: admin, keeper, token mint, USDC mint, pool token account, pool USDC account, cap, mock rate.
- `Mandate`: owner, owner token, mints, amount, destination, rule, expiry, created_at, status.
- `create_mandate`: checks the token account, the delegate, the amount cap, the destination and the expiry.
- `execute_exit`: checks the keeper, the status, the expiry, the bound token account, the pool accounts, the delegate and the slippage floor, then transfers the token to the pool and the USDC to the owner.
- `revoke`: the owner sets the status to Revoked.
- The Phase 2a mock pool: two SPL token accounts owned by the config PDA.

## Proof

| Test | What it proves | Result |
| --- | --- | --- |
| `test_initialize_config` | The config stores the admin, keeper, mints, pools and cap | PASS |
| `test_create_mandate_and_exit` | The mandate is Active, the exit moves 100 tokens and 100 USDC, the status is Exited | PASS |
| `test_wrong_keeper_is_rejected` | A non-keeper gets `Unauthorized` | PASS |
| `test_low_min_out_is_rejected` | A keeper floor below the mandate slippage gets `SlippageExceeded` | PASS |
| `test_wrong_owner_token_is_rejected` | A different token account gets `WrongTokenAccount` | PASS |
| `test_revoke_then_exit_is_rejected` | An exit after a revoke gets `MandateNotActive` | PASS |

- `cargo test -p vault --test test_mandate`: 6 passed, 0 failed, in 2.45s.
- The program `.so` is 195,336 bytes, built at 18:12.
- The program ID is `DabC6gdyG8uQokigNeu9DrdwPUxENJryQBwqN8UTzdbp`; the deploy keypair is aligned.

## The dependency conflict

- A fresh `Cargo.lock` resolved Solana 4.4.2 against LiteSVM 0.15 and produced 53 compile errors inside `litesvm`, not in the vault program.
- The template `Cargo.lock` from Anchor 1.2.2 is the known-good graph.
- The direct error-crate dev-deps were removed; the custom error code is asserted through the debug string.
- The toolchain is 1.99.1; the workspace minimum is 1.98.1; `anchor-spl/idl-build` is enabled.

## What is not proven

- The remaining failure cases: amount over cap, wrong mint, wrong destination, missing delegate, delegated amount low, expired, replay, wrong pool.
- The real Jupiter CPI. Phase 2a uses the mock pool.
- The devnet deployment. No transaction yet.
- The keeper. No 24/7 process yet.
- Mainnet.

## Next

1. Add the remaining failure cases.
2. Run `anchor build` for the IDL with the corrected toolchain.
3. Write the keeper and the client.
4. Deploy to devnet and run the end-to-end.