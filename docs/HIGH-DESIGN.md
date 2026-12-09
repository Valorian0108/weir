# High Design

Date: 2026-12-08. Status: draft for owner review. No program code yet.

This document decides how the stop price is proven on-chain. It is the design for the hardened program that replaces the current devnet proof. The current program `5cEnq...` stays as the proof. The hardened version gets a new program ID.

## The problem in plain language

The current devnet program lets the keeper write the price and supply the trigger. The high is kept off-chain by the app. That means a malicious or buggy keeper can write a low price, or supply a trigger that is already below the market, and sell the holder's tokens early. The holder approved a delegate, so the program can move the tokens. The keeper should not have that power.

The hardened design moves three things on-chain: the price the program trusts, the high the stop is measured from, and the count that proves the price stayed below the line. The keeper still chooses when to call, but it cannot choose what the price is. If it calls, the program reads the source itself. If it does not call, nothing happens, and that omission is visible.

## The model in one page

- Each token has a shared price history. A permissionless `observe_price` call reads the token's configured source, checks it, and appends a sample.
- Each order has its own high and its own trigger counters. A permissionless `sync_mandates` call reads the shared history and updates up to eight orders in one transaction.
- The high is the maximum of the five minute TWAP values since the order was created. It only rises. The keeper cannot set it.
- The trigger is the current TWAP at or below the sell price for two syncs at least 30 seconds apart. The sell price is the high minus the stop percentage. The program counts the two syncs; the keeper cannot supply the count.
- The exit is permissionless once the trigger is true. The program recomputes the TWAP, checks the route, checks the floor, sells, takes the fee, and writes the receipt.
- The residual is omission. A keeper that stops calling freezes the line and the trigger. The app shows the age of the last observation, the hosted keeper has an external alert, and the holder can call the same instructions. The audit covers it.

## Why a TWAP and not the spot

A spot price can be moved inside one transaction. An attacker can borrow, swap, push the pool price down, trigger the stop, buy the tokens cheap, and restore the pool, all in one block. A time weighted average price, or TWAP, is the average of the price over a window. To move it, the attacker has to hold the price away from the true level for most of the window, which costs real slippage and fees and is visible on-chain. The TWAP is not free to manipulate, but it is not immune either. The depth floor and the order cap limit how much can be gained.

The high is also built from the TWAP, not the spot. A single wick should not raise the high and arm a false stop. The five minute average smooths the wick. The cost is that a real peak is recognized a few minutes late, so the high can be slightly lower than the true peak. That makes the stop line slightly lower and the sale slightly later. It is the safer direction for a stop that is meant to protect a holder, not to trade every wiggle.

## The observation pipeline

There are two instructions, and they are separate for a reason.

### observe_price

Called once per token per 30 seconds, by the keeper or anyone.

It reads the token's configured source, which is described in `docs/ORACLE-DECISION.md`:

- Pyth Pro Compatible price account for SOL, WIF and BONK.
- Raydium CLMM DOGE/USDC pool for DOGE, with the Pyth account as a cross-check when it is fresh.
- Raydium CLMM PEPE/SOL pool for PEPE, with no Pyth source.
- The scripted demo price for DEMO on devnet.

It computes the spot price in USD with nine decimals, and the pool depth in USD with nine decimals. Nine decimals, not six, because BONK and PEPE trade below one cent and six decimals would round them by several percent. For a pool quoted in SOL, it reads the Pyth SOL account for the SOL leg, and cross-checks that leg against the SOL/USDC pool. For a pool quoted in USDC, the quote leg is one dollar by definition.

It appends a sample to the token's ring buffer:

| Field | Type | Meaning |
|---|---|---|
| at | i64 | The sample time, from the Clock sysvar |
| slot | u64 | The slot of the sample |
| spot_usd | u64 | The spot price, nine decimals |
| twap_usd | u64 | The five minute TWAP at this sample, nine decimals |
| depth_usd | u64 | The pool depth, nine decimals |
| source | u8 | Pyth, Dex, or Scripted |

The ring holds 32 samples. At 30 seconds per sample, that is 16 minutes, enough for a five minute window with room for gaps.

It recomputes the TWAP as the time weighted average of the samples in the last 300 seconds. The minimum is 10 samples. A gap longer than 120 seconds between samples invalidates the window until 10 fresh samples are in it. The order pauses rather than using a stale average.

It checks the source before appending:

- The Pyth account is the PDA derived from the pinned push oracle program and the feed ID, and the owner is the pinned receiver.
- The feed ID in the account matches the config.
- The verification level is full.
- The publish time is not in the future and not older than the max age.
- The confidence divided by the price is at or below the max confidence.
- The price is positive.
- The pool account is the pinned pool, owned by the pinned DEX program, and the mints match.
- The depth is at or above the floor.
- Where both sources are available, their prices are within the divergence tolerance.

If any check fails, the instruction refuses. The app shows the reason. The old sample stays in the ring and ages out.

### sync_mandates

Called once per token per 30 seconds, by the keeper or anyone, with up to eight orders.

It reads the token history's current TWAP and depth, then for each order:

- If the TWAP is above the order's high, raise the high and record the high time.
- If the TWAP is at or below the sell price, advance the price trigger. The first below sample sets the first time. A second below sample at least 30 seconds after the first sets the confirmation. A sample above the line resets the count.
- If the depth is at or below the depth line, advance the depth trigger in the same way.
- Record the sync time.

The sell price is `high × (1 - stop_bps / 10,000)`. With the default 2,000 bps, that is 20 percent below the high.

The depth line is `depth_high × (1 - liquidity_drop_bps / 10,000)`. With the default 3,000 bps, that is 30 percent below the depth high.

The order is armed as soon as it is created if the token history is valid. If the token history is not valid, `create_mandate` refuses. A new token needs about five minutes of observations before the first order. The app labels that state "price history warming up."

### execute_exit

Called by the keeper or the holder when the trigger is true. It is permissionless: the program does not require the keeper's signature, because the trigger is proven on-chain. The caller pays the transaction fee.

It recomputes the TWAP from the history, then checks:

- The order is active and not expired.
- The trigger is confirmed for the price or the depth, with the two samples at least 30 seconds apart.
- The history has a valid TWAP and the newest sample is not older than the max age.
- The owner token account is the bound account, owned by the holder, with the right mint, and the delegate is the order authority with at least the order amount.
- The destination is the bound USDC account, owned by the holder.
- The route is the pinned Jupiter program, with the expected mints and the expected source and destination accounts.
- The token balance of the owner decreases by exactly the order amount.
- The USDC balance of the destination increases by at least the net floor.
- The fee is at most the cap, and the treasury is the configured account.

It then sells, takes the fee, and writes the exit fields and the receipt event.

## The instructions

| Instruction | Caller | Job |
|---|---|---|
| initialize_global | admin | Create the config, the treasury, the fee and the pause |
| initialize_token | admin | Pin the mint, the source, the feed, the pool and the limits |
| create_mandate | holder | Approve the delegate, store the amount, the stop, the expiry and the high at creation |
| observe_price | anyone | Read the source, append the sample, recompute the TWAP and emit the event |
| sync_mandates | anyone | Raise the high and advance the two checks for up to eight orders |
| execute_exit | anyone | Check the trigger, sell through Jupiter, enforce the floor and the fee |
| revoke | holder | Clear the delegate and set the status Revoked |
| expire | anyone | Set the status Expired after the expiry |
| close | holder | Close the order and reclaim the rent after exit, revoke or expiry |

## The accounts

### GlobalConfig

| Field | Type | Purpose |
|---|---|---|
| admin | Pubkey | The upgrade and parameter authority, a multisig before mainnet |
| treasury | Pubkey | The USDC account for the success fee |
| usdc_mint | Pubkey | The USDC mint |
| usdc_decimals | u8 | Six on mainnet |
| fee_bps | u16 | 50 for the 0.5 percent success fee, capped at 100 |
| paused | bool | The emergency pause, admin only |
| bump | u8 | The PDA bump |

### TokenConfig

| Field | Type | Purpose |
|---|---|---|
| mint | Pubkey | The token mint |
| token_decimals | u8 | The mint decimals |
| primary | enum | Pyth, Dex, or Scripted |
| fallback | enum | Dex or None |
| cross_check | enum | Pyth, Dex, or None |
| pyth_feed_id | [u8; 32] | The feed ID, zero for a DEX-only token |
| pyth_account | Pubkey | The expected Pro Compatible account, checked against the derived PDA |
| pool | Pubkey | The pinned DEX pool, used as the primary or the fallback |
| pool_kind | enum | RaydiumAmmV4, OrcaWhirlpool, RaydiumClmm |
| quote_mint | Pubkey | USDC or SOL |
| quote_decimals | u8 | The quote mint decimals |
| max_price_age | i64 | 180 seconds |
| max_conf_bps | u16 | 100 for 1 percent |
| max_divergence_bps | u16 | 200 for 2 percent |
| depth_floor_usd | u64 | 25,000 dollars, nine decimals |
| twap_window | u32 | 300 seconds |
| min_samples | u8 | 10 |
| cap_usdc | u64 | The per-order cap, 250 dollars at the beta |
| route | enum | TestPool or Jupiter |
| jupiter_program | Pubkey | The pinned Jupiter program for the real route, zero for the test pool |
| test_pool_token | Pubkey | The devnet test pool token vault |
| test_pool_usdc | Pubkey | The devnet test pool USDC vault |
| bump | u8 | The PDA bump |

### PriceHistory

Seeds: `["history", mint]`.

| Field | Type | Purpose |
|---|---|---|
| mint | Pubkey | The token |
| samples | [Sample; 32] | The ring buffer |
| head | u8 | The next write position |
| count | u8 | The valid samples, at most 32 |
| seq | u64 | A monotonic counter, one per accepted sample |
| twap_usd | u64 | The current five minute TWAP |
| twap_at | i64 | The time of the newest sample used |
| twap_valid | u8 | 1 when the window has enough fresh samples, 0 otherwise |
| depth_usd | u64 | The current depth |
| depth_at | i64 | The time of the depth sample |
| spot_usd | u64 | The current spot |
| spot_at | i64 | The time of the spot |
| bump | u8 | The PDA bump |

The ring is a zero-copy account in the program. The 1.6 KB account is read in place, which keeps the SBF stack under its 4 KB limit. The `twap_valid` flag and the sample source are `u8` values for the same reason.

### Mandate

Seeds: `["mandate", owner, mint]`, as today.

The current fields stay. The new fields are:

| Field | Type | Purpose |
|---|---|---|
| high_twap_usd | u64 | The high since creation, nine decimals |
| high_at | i64 | The time of the sample that set the high |
| high_depth_usd | u64 | The depth high since creation |
| depth_high_at | i64 | The time of the depth high |
| below_count | u8 | The confirmed below samples |
| first_below_at | i64 | The first below sample time |
| last_below_at | i64 | The last below sample time |
| depth_below_count | u8 | The depth below samples |
| first_depth_below_at | i64 | The first depth below time |
| last_depth_below_at | i64 | The last depth below time |
| last_sync_at | i64 | The last sync time |
| last_sync_seq | u64 | The history sequence at the last sync |

The status gains `Expired` alongside `Active`, `Exited` and `Revoked`. Expiry is a permissionless `expire` instruction that sets the status when the time passes, so the order cannot be executed after expiry even if the keeper is asleep.

### Authority

Seeds: `["authority", mandate]`. The delegate the holder approves. It signs the token transfer and the Jupiter CPI. It holds no data.

## The high and the two checks

The high is per order, because the stop is measured from the price when the holder placed the order, not from the token's all-time high. The order stores the high at creation from the shared history, then raises it in `sync_mandates`.

The two checks are:

1. The current TWAP is at or below the sell price.
2. The condition has been observed twice, at least 30 seconds apart, with a new history sequence between them.

The first check proves the market is below the line. The second proves it stayed below long enough that a single wick or a single bad sample is not enough. The keeper cannot fake either check, because both read the history the program wrote.

The same two checks apply to the depth trigger. A pool that loses 30 percent of its depth in one sample does not trigger until a second sample confirms it.

## The exit price and the floor

The sell price is `high_twap_usd × (1 - stop_bps / 10,000)`.

The amount is the order amount. The expected USDC at the sell price is computed with the same `usdc_out` math the current program uses, which handles the token decimals and the price exponent.

The floor is the expected USDC minus the slippage, `expected × (1 - slippage_bps / 10,000)`. The default slippage is 500 bps, 5 percent.

The floor is anchored to the sell price, not the live price. If the market gaps below the floor, the route returns less than the floor, the program refuses, and the order stays active. The holder is not sold at a price worse than the floor. The app says "the sale will not accept less," not "you will get this much."

The fee is 50 bps of the USDC out, capped at 100 bps, and it is charged only on a successful sale. The floor is applied to the holder's net, so the route must return enough that the net after the fee is at least the floor. The fee goes to the treasury. On revoke or expiry the fee is zero.

## The DEX route

The route is a Jupiter v6 swap. The fee is the Jupiter platform fee, 50 bps, with the fee account set to the treasury. The route destination is the holder's USDC account. The program does not trust the route data. It trusts the balances.

The route accounts are passed by the caller. The program checks the pinned Jupiter program, the source token account is the owner token, the destination is the bound USDC account, the treasury is the fee account, the mints match, and the authority PDA is the signer. It records the token, destination and treasury balances before the route, invokes the route, and checks the deltas after.

The checks are:

- The owner token decreased by exactly the order amount.
- The destination USDC increased by the net.
- The treasury USDC increased by the fee.
- The fee equals the configured 50 bps of the gross, and the net is at least the floor.
- No other token account of the holder is touched, because the delegate is exact and the authority PDA is the only signer.
- The route did not leave the tokens in an intermediate account, because the owner token delta is exact and the transaction is atomic.

If the route fails, the whole transaction reverts. If the route succeeds but returns too little, the program refuses and the transaction reverts. The order stays active.

The Jupiter CPI and the platform fee are built and tested with the mock program. The real route is built from the Jupiter Swap V2 `build` endpoint, keyless, with `platformFeeBps` 50, the treasury as `feeAccount`, the holder's USDC as the destination, and `taker` set to the holder. The keeper fetches the route at exit time, because the route changes between calls. The fork test loads the real Jupiter, Raydium, Whirlpool and PancakeSwap programs and the real pool accounts, and checks the destination net and the exact treasury fee.

## The errors

The new program should have named errors, not generic failures. The main ones:

- SourceMissing, SourceStale, SourceFuture, SourceMismatch, FeedMismatch, AccountMismatch.
- ConfidenceTooWide, PriceInvalid, ExponentInvalid, DivergenceTooWide.
- PoolMismatch, PoolTooThin, QuoteMismatch, HistoryNotReady, HistoryStale, TwapInvalid.
- HighNotSet, TriggerNotReached, ConfirmationMissing, ConfirmationTooSoon, AlreadyConfirmed.
- MandateNotActive, MandateExpired, MandateIdMismatch, DelegateMissing, DelegateAmountTooLow.
- WrongOwner, WrongTokenAccount, WrongDestination, WrongMint, AmountTooHigh, AmountZero.
- FloorNotMet, RouteMismatch, RouteFailed, FeeTooHigh, TreasuryMismatch.
- MathOverflow, Paused, Unauthorized.

## The test matrix

| Test | Setup | Expected |
|---|---|---|
| High starts at creation | Valid history, create order | High equals the current TWAP |
| High rises | New TWAP above the high | High updates, high time updates |
| High never falls | New TWAP below the high | High and high time unchanged |
| High is per order | Two orders, different creation times | Each high starts at its own creation |
| One below sample | TWAP below the line once | No trigger |
| Two below, too close | Two syncs in the same slot | No trigger |
| Two below, 30 seconds | Two syncs 30 seconds apart | Trigger |
| Recovery resets | Below, then above, then below | Count restarts |
| Stale Pyth | Pyth age above max | DEX fallback used |
| Missing Pyth and DEX | Both invalid | Token refused |
| Wide confidence | Confidence above 1 percent | Refused |
| Divergence | Pyth and DEX 3 percent apart | Refused |
| Wrong feed | A different feed account | Refused |
| Wrong owner | A different receiver owner | Refused |
| Thin pool | Depth below 25,000 | Refused |
| Gap below floor | Route returns 4 percent less | Refused, order active |
| Route at floor | Route returns exactly the net floor | Passes |
| Wrong destination | A different USDC account | Refused |
| Delegate missing | Delegate cleared | Refused |
| Delegate too low | Delegated amount below the order | Refused |
| Expired | Time past expiry | Refused, status Expired |
| Revoked | Holder revoked | Refused |
| Double exit | Second exit after success | Refused |
| Fee cap | Fee above 100 bps | Refused at config |
| Fee on success | Successful sale | 50 bps to treasury, net to holder |
| Fee on revoke | Holder revokes | No fee |
| Math overflow | Extreme amount and price | Refused, no wrap |
| Zero price | Source returns zero | Refused |
| Future price | Publish time ahead | Refused |

The layout and math tests run in LiteSVM against the real account data shapes. The Pyth adapter tests use the observed WIF, SOL and BONK accounts. The DEX adapter tests use the observed WIF, BONK, DOGE and PEPE pools. The route tests use the test pool and the mock Jupiter program, and the real route is proven on a forked mainnet copy with the real Jupiter, Raydium, Whirlpool and PancakeSwap programs and accounts, with the holder absent and the order authority PDA as the only signer.

## The residual risks

These are stated, not hidden.

- Keeper omission. If the keeper stops calling, the history goes stale and the order cannot exit. The app shows the age, the hosted keeper has a health endpoint and an external alert, and the holder can call the instructions. The program cannot force a keeper to act without a permissionless incentive; the 0.5 percent fee is that incentive.
- Keeper timing. The keeper chooses when to call, so it can time a below sample around a wick. The five minute TWAP and the 30 second confirmation reduce this. They do not remove it. Every call is on-chain and visible.
- Depth proxy. In a concentrated liquidity pool, the vault balance includes liquidity that is out of range and not tradeable at the current price. The vault balance can overstate the tradeable depth. Version one uses the vault balance and states the limitation. The audit decides whether to switch to active liquidity from the tick arrays.
- Pyth push liveness. The Pro Compatible mailboxes are filled by the Pyth Data Association or another pusher. If a mailbox stops, the DEX fallback takes over. If both fail, the token is refused.
- Jupiter route. The route is untrusted. The program checks the pinned program, the fee account, the authority and the balances, not the route's internal steps. A malicious route can waste compute or fail, but it cannot take more than the exact delegate amount, and it cannot send less than the floor because the transaction reverts. The mock program proves the CPI and the platform fee; the real route is proven on a fork.
- Upgrade authority. The program is upgradeable at first. The admin is a multisig before mainnet, and the audit reviews the upgrade path. A migration to a frozen program is a later decision.

## The rollout

1. Generate the new program ID and the skeleton: the accounts, the nine instructions, the errors, the events, the client encoders and decoders.
2. Build the Pyth adapter for SOL, WIF and BONK, and the DEX adapter for Raydium AMM v4, Orca Whirlpool and Raydium CLMM. Test against the observed accounts.
3. Build the two-check state and the exit constraints in LiteSVM. Run the matrix.
4. Build the Jupiter CPI and the balance checks. Test the test pool and the mock program, then the forked mainnet Jupiter route. Proven on the fork with the holder absent and the order authority PDA as the delegate.
5. Wire the keeper's `observe_price` and `sync_mandates` loops, the health endpoint, and the app's high and age display.
6. Run the devnet proof with the five tokens and the DEMO token. Then freeze the code for the audit.
7. Audit, legal review, multisig, then mainnet.

## The decisions requested

1. The two checks on-chain, as described, or the keeper's off-chain count. The recommendation is on-chain.
2. The TWAP window at 5 minutes, or 10 or 30 minutes. The recommendation is 5 minutes for responsiveness, with 30 second samples.
3. The depth measure at the vault balance for version one, or the active liquidity from the tick arrays. The recommendation is the vault balance, with the limitation stated.
4. The depth floor at 25,000 dollars, or 50,000. The recommendation is 25,000, with the pilot on SOL, WIF and BONK, which are all above 100,000.
5. The maximum price age at 180 seconds, or 120. The recommendation is 180, because the WIF and BONK mailboxes were 132 seconds old at the check.
6. The fee floor on the net, as described, or on the gross. The recommendation is the net, so the holder's 5 percent is real after the fee.
7. The pilot tokens: SOL, WIF and BONK. DOGE and PEPE are available but flagged thin until their Pyth mailboxes are pushed fresh or the owner accepts the DEX-only risk.