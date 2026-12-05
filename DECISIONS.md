# DECISIONS

## Phase 0, 2026-12-05

- V0-01: PHASE 0 APPROVED. Owner's word: "go". The default envelope is accepted: WIF, 20 percent trailing stop, 30 percent liquidity drop, 5 percent of the smallest pool, 5 percent slippage, two checks 30 seconds apart. Devnet only. No real funds.
- V0-02: NON-CUSTODIAL DELEGATE. The user keeps the token. The program's PDA is the SPL token delegate for a specific amount. The program can only swap the approved amount to USDC and send the USDC back to the user. The user can revoke at any time.
- V0-03: MAINNET SIGNAL, DEVNET EXECUTION. The trigger uses real mainnet CoinGecko pool data and a mainnet Jupiter quote. The execution runs on devnet with a test token. The UI shows three numbers: real signal, real quote, test fill.
- V0-04: ATTRIBUTION. "Data by Coingecko API" is a hard hackathon rule. It appears as one quiet line in the data footer on every data screen, not as a banner.
- V0-05: PERFECT, NOT 100 PERCENT. The product is perfect inside the envelope and refuses everything outside it. The refusal is a feature, not a disclaimer.
- V0-06: LOCAL GIT, NO PUSH. The no-commit order is amended for this build: local commits only, no remote, no push. If the owner vetoes, the fallback is dated folder copies.
- V0-07: THE TOOLCHAIN GAP. The Windows-side check reported Solana CLI and Anchor CLI missing. The build waited for a WSL2 or Docker decision.
- V0-08: TOOLCHAIN READY IN WSL2. The WSL2 Ubuntu check found Solana CLI 4.3.2 and Anchor CLI 1.2.2 already installed, with Rust 1.99.1 and Cargo 1.99.1. The program builds in WSL2 at `/mnt/c/Users/USER/vault-agent`. The UI can run on Windows. A fresh vault keypair will be generated for the program; the existing `krypt-solana` key is not reused. Phase 0 is complete.

## Phase 1, 2026-12-05

- V1-01: THE SIGNAL LAYER IS BUILT. Domain types, the WIF envelope, the trigger engine, the CoinGecko Pro client, the replay and event finder, the live signal CLI, the backtest CLI and the depth collector. 23 tests pass and the typecheck is clean.
- V1-02: THE EXACT-THRESHOLD FIX. A 20 percent drop computes as 19.999999999999996 in binary floating point. The trigger now uses a 1e-9 percentage-point tolerance so the exact threshold fires. Locked by test.
- V1-03: THE BACKTEST METRIC. The first run compared the exit to the daily close peak. The report now uses the replay's own trail high and the low after the trigger. The five events are spaced at least 30 days apart so they are not all from the same month.
- V1-04: THE BACKTEST IS CLOSE-BASED HOURLY. The live poll is 30 seconds. The liquidity guard is unit-tested but not backtested on real historical depth because the OHLCV endpoint does not return pool reserves over time. The collector starts the real depth series now. Phase 2 waits for either enough depth history or a written decision to carry the limitation.
- V1-05: THE PROOF. WIF backtest, five events, fired 5 of 5, average kept 78.64 percent of the trail high, saved versus the low after the trigger ranged from 3.38 to 52.10 percent. Live signal on 2026-12-05: WIF about $0.107, 24h high about $0.14, drawdown 22.22 percent, envelope OK, maximum position $3,859.36. Collector wrote one clean line at 2026-12-05T16:09:21.567Z with aggregate depth $3,122,656.57 across 2 qualifying pools.
- V1-06: PHASE 2 PROCEEDS IN PARALLEL. The owner challenged the strict Phase 1 gate ("why do I need to wait"). The price stop is proven; the liquidity guard is unit-tested and pending real-depth validation. The collector runs in parallel. Phase 2 does not depend on the guard's historical backtest. If the guard proves weak, it will be tuned or dropped; the price stop and the program stand. The guard is a known limitation, not a blocker.

## Phase 2, 2026-12-05

- V2-01: ANCHOR 1.2.2 SHAPE. The installed template puts each instruction in its own module, uses `#[derive(InitSpace)]`, and tests with LiteSVM. `CpiContext::new_with_signer` takes the program Pubkey, not an AccountInfo. `ctx.bumps` only contains inferred bumps; the config uses an explicit bump, so the code reads `config.bump`. The first compile caught both before any test.
- V2-02: THREE PRE-TEST GAPS FIXED. The keeper is stored in the config and checked in `execute_exit`; the mandate binds the exact owner token account; the program enforces the user's slippage floor against the mock expected output. The test plan covers them.
- V2-03: COMPILE GATE. The program must pass `cargo check` before any LiteSVM test. The first compile failed on the shape; the fix is applied and the recompile is clean (15.73s).
- V2-04: MOCK POOL MODEL. Phase 2a uses two normal SPL token accounts owned by the config PDA, created with keypairs and stored in the config. The config PDA cannot sign an account creation in the LiteSVM test, so the pool accounts are not program PDAs. The program checks their addresses, owners and mints in `execute_exit`. Phase 2b replaces the mock pool with Jupiter.
- V2-05: TOOLCHAIN PIN CORRECTED. The Anchor 1.2.2 template pins Rust 1.89.0, but LiteSVM 0.15 and the Solana 4.4.2 dependency graph require Rust 1.98.1. The program `.so` built in 7m 59s, but the IDL build failed on the old host toolchain. The pin is now 1.99.1, the workspace minimum is 1.98.1, and `anchor-spl/idl-build` is enabled. The deploy keypair was aligned to the declared program ID `DabC...` to remove the mismatch warning. The `.so` is at `target/deploy/vault.so`.