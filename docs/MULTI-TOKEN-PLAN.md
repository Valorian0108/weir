# Multi-Token Build Plan

Status: DRAFT, awaiting the owner's approval. Date: 2026-12-07.
Working name: Vault. This is not the product name; the UI uses a neutral placeholder.
Boundary: devnet only, test tokens worth zero, no mainnet, no real funds, no custody, local git with no push.

## 1. The product

A non-custodial stop order for Solana tokens. The user keeps the token, approves a limited delegate for the amount they choose, and the monitor sells that amount to USDC when the trailing stop or the liquidity guard fires. The user can cancel and remove the permission at any time. One order per wallet and token. After an exit or a cancel, the order is closed and a new one can be opened on the same token.

The home is the supported token list. Selecting a token opens its detail: price, 24h high, drawdown, pool depth, the order card, the monitor, the receipt. The UI uses the 27 fixes in `docs/UI-FIXES.md` and the Daylight Console language in `docs/UI-COMPONENT-AUDIT.md`.

This build is the Phase 2 UI plus the multi-token engine. The plan's Phase 3 execution and failure layer is not built: no tranches, no SOL-first routing, no priority fee ladder, no failure drills. That deferral stays as the owner approved it.

## 2. The five tokens

| Symbol | Real mint | Real decimals | Price at 2026-12-07 16:40 UTC | Pool depth | Test mint | Test decimals | Test cap |
|---|---|---|---|---|---|---|---|
| WIF | EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm | 6 | $0.1236 | $3.66M aggregate, smallest qualifying $89.5K | new | 6 | $1,000 |
| SOL | So11111111111111111111111111111111111111112 | 9 | $60.28 | $704M aggregate | new | 6 | $1,000 |
| BONK | DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 | 5 | $0.000001924 | $5.48M aggregate | new | 6 | $1,000 |
| DOGE | DoGEV7LASBkQbibMc5k5vKnTZoMg423GpJ5QtJEGfm7R | 8 | $0.0494 | $370K aggregate, top pool $120K | new | 6 | $1,000 |
| PEPE | PEPEqnuuCDbBC89p1u9vpnP1KQ2oj1xTcQBsjt9X55m | 4 | $0.00000368 | $378K aggregate, top pool $61K | new | 6 | $1,000 |

The test mints are ours, six decimals each, with the token symbol as the display name and no test prefix or suffix. The test USDC reuses the existing mint `FAMMPE1KqAqLNwRxU2sgVki6y2722L2VSpVDWpVcdifs` if its mint authority is the deploy wallet; otherwise the setup creates a new test USDC mint. The real mints and prices are the reference; the test tokens are worth zero. The app states the devnet boundary once, in the header.

The test cap is $1,000 per token. The real envelope's 5 percent of the smallest pool is still computed and shown; the test cap is the stricter limit. Each test pool holds $1,500 test USDC, enough for a $1,000 order plus a 50 percent price rise.

DOGE and PEPE are thin on Solana. Their Solana mints track the real prices, but the top pools hold about $120K and $61K. At the real 5 percent rule the cap would be $3K to $6K, which is a large share of a thin pool. The $1,000 test cap keeps the demo honest and the price impact small. The mainnet listing cap is a separate decision.

The real token decimals (4, 5, 6, 8, 9) drive the price math and the display precision. The test mints are all 6 decimals, so the unit price is the real price and the test amount is shown in the same token units.

## 3. The price path

The server price, as agreed. The keeper fetches CoinGecko, writes the price to a program-owned price account, and the program reads it. No Pyth subscription for the devnet build. Pyth is deferred because the free plan does not include WIF, BONK or PEPE; the request can run in parallel and the key stays in `.env` for the future.

The price account is a PDA with seeds `["price", mint]`. It stores the mint, the price as an i64, the exponent as an i32, the publish time as an i64, the slot as a u64, and the bump. Only the keeper named in the global config can call `update_price`. The program checks the signer, the token config, price greater than zero, and a publish time that is not in the future by more than 60 seconds. It stores the price and emits a `PriceUpdated` event.

The exit transaction carries two instructions: `update_price`, then `execute_exit`. If the exit fails, the price write rolls back and the retry rewrites it. The price is fresh in the same slot. The program checks the price age against the token config's `max_age` of 60 seconds.

The keeper also writes a heartbeat price for all five tokens every 60 seconds while it runs. The create order path reads the price account and requires it to be no older than 5 minutes; if it is older, the app says the price is updating and asks the user to retry. The heartbeat gives creates a fresh price without making the user wait for a keeper cycle.

The trust boundary is stated plainly. The server is trusted to report the market price. The program limits the damage with the keeper signer check, the age check, a wide sanity band against the last price, the pool's USDC balance, the per-order cap, the user's slippage floor, and the expiry. The app shows the on-chain price and the time on the receipt. On devnet, with test tokens, this is the right trade. On mainnet, Pyth or a DEX price should be the source. The price account's fields are source-agnostic, so a Pyth adapter can write the same fields when the plan covers the feeds. The program's interface does not change.

Hosting is part of the product. The keeper must run all the time for the stop to fire. Devnet runs on this machine for the demo. The mainnet plan needs a small VPS, a restart policy, a funded wallet and an alert. The app shows the keeper online or offline per token, so the dependency is visible.

## 4. The program

A new program crate, working folder `programs/guard`, with a new program ID. The old single-token program `DabC6gdyG8uQokigNeu9DrdwPUxENJryQBwqN8UTzdbp` stays on chain as the proof. The new crate copies the helpers and the test harness; the old crate and its 16 tests stay green.

### Accounts

- GlobalConfig, seeds `["global"]`: admin, keeper, usdc mint, bump.
- TokenConfig, seeds `["token", mint]`: mint, token decimals, pool token account, pool usdc account, cap in USDC, max price age, bump.
- PriceAccount, seeds `["price", mint]`: mint, price i64, exponent i32, publish time i64, slot u64, bump.
- Mandate, seeds `["mandate", owner, mint]`: owner, mint, owner token account, amount, stop bps, liquidity bps, slippage bps, mandate id, created at, expiry, status, bump.

The pool accounts are PDAs of the program with seeds `["pool_token", mint]` and `["pool_usdc", mint]`, owned by the global config PDA. The setup does not need keypairs for them, and the program verifies them by seeds.

### Instructions

1. `initialize_global_config(admin, keeper, usdc_mint)` creates the global config. Admin only. One time.
2. `initialize_token_config(mint, cap_usdc, max_price_age)` creates the token config, the price account, the pool token account and the pool usdc account. Admin only. Idempotent check.
3. `create_mandate(amount, stop_bps, liquidity_bps, slippage_bps, expiry)` checks the token config, the amount, the USD value against the cap using the price account (no older than 5 minutes), the owner token account and the delegate. The app sends the SPL approve and this instruction in one transaction, signed by the owner.
4. `update_price(price, exponent, publish_time)` is keeper only. It checks the signer, the price, the time and the wide band, writes the price account, and emits the event.
5. `execute_exit()` is keeper only. It checks the mandate status and expiry, the mandate id, the price age, the pool accounts, the delegate, the payout and the slippage floor. It transfers the token from the owner to the pool, transfers USDC from the pool to the owner, marks the mandate exited and emits the receipt.
6. `revoke()` is owner only. It CPIs the SPL revoke to remove the delegate, marks the mandate revoked and emits an event.
7. `close_mandate()` is owner only. It is allowed when the mandate is exited or revoked. It closes the account and returns the rent to the owner.

### Exit math

`usdc_out = amount * price * 10^usdc_decimals / 10^(token_decimals - exponent)`, computed in u128 with the exponent sign handled explicitly. The floor is `usdc_out * (10,000 - slippage_bps) / 10,000`. The pool payout must meet the floor and the pool must hold enough USDC, otherwise the exit refuses with `SlippageExceeded` or `PoolInsufficient`.

The test pool pays the oracle price. It is a fixed-price pool, not an AMM, so the test trade has no slippage. The slippage refusal is exercised with a test fixture whose pool payout is set below the floor. The mainnet route, where a DEX quote differs from the oracle, is a later build. The plan says this plainly rather than pretending the test pool has slippage.

### Close and reopen

The mandate PDA is unique per owner and mint, so one wallet has one order per token. The exit does not close the account; the owner closes it after reading the receipt. After close, the same PDA can be initialized again for a new order. The mandate stores a `mandate_id` taken from the slot at creation, and `execute_exit` takes the id and checks it. A stale keeper retry after a close and reopen is refused instead of exiting the new order.

### Errors

The current 6000 to 6016 set stays for the old program. The new program adds `PriceStale`, `PriceFuture`, `PriceInvalid`, `PriceWriterUnauthorized`, `TokenConfigMismatch`, `PoolMismatch`, `CapExceeded`, `PoolInsufficient`, `MandateExpired`, `MandateNotClosable`. The exact codes are fixed when the IDL is built, and the client tests re-derive the discriminators.

### Token program

Classic SPL only for the first pass. The five real mints and the five test mints are classic. Token-2022 and transfer hooks are out of scope and refused with a clear error.

## 5. Test tokens and pools

`npm run setup:devnet` creates, idempotently:

- The global config, with the admin and keeper.
- The five test mints, six decimals, mint authority the deploy wallet, no freeze authority.
- The five token configs, price accounts and pool PDAs.
- The five pool USDC accounts, funded with $1,500 test USDC each, and the pool token accounts at zero.
- The test USDC mint, reused or created.

The script prints every address. The deploy wallet pays the rent. The current balance is 4.377 SOL, enough for the new program (about 0.5 SOL), the configs and mints (about 0.1 SOL), the pools, and the fees.

The faucet mints 10,000 WIF, 20 SOL, 600,000,000 BONK, 25,000 DOGE and 300,000,000 PEPE to the connected wallet, plus 0.05 devnet SOL if the wallet balance is low. These are about twice the $1,000 cap at the current prices. The faucet is rate limited per wallet and logs each request. The mint authority is the server key; the test tokens are worth zero.

The faucet creates the associated token accounts if they are missing and is safe to repeat. The app shows the balances after the faucet lands.

## 6. The keeper

The keeper watches every token with an active order. It reads the order index, the mandate, the token config, the signal from CoinGecko and the pool depth. It uses the same two readings 30 seconds apart as the current WIF keeper.

On a trigger it fetches the current price, builds one transaction with `update_price` and `execute_exit`, sends it, confirms it, reads the receipt and logs it. A transient error is retried. One token's failure does not stop the others. The liveness timestamp is the last successful cycle per token, and the app shows the oldest.

The trailing high is tracked per order off-chain. The liquidity guard uses the real mainnet depth and a 30 percent drop from its high. The keeper stops watching an order after expiry, exit or revoke.

The keeper key is the global keeper. It signs the price update and the exit. The program enforces the amount, the destination, the price, the slippage, the expiry and the status, so the keeper cannot move the token anywhere else.

The per-tick catch and the RPC retries from lesson 9 carry over. The disk check from lesson 10 and the WSL key start from lesson 11 are in the runbook. The keeper logs to `data/keeper.json` keyed by mint, and the app reads the same file.

## 7. The app and API

The home is the five supported tokens. Each row shows the symbol, the live price, the 24h high and drawdown, the wallet balance, the order state and the maximum order. A row opens the token detail. The faucet is one action on the home.

The detail shows the token header, the price, the 24h high, the drawdown, the pool depth, the order card, the monitor card, the receipt and activity, and the details drawer with the addresses.

Routes:

- `GET /api/tokens` returns the supported list with the live prices and depths.
- `GET /api/state?mint=` returns the token config, the signal, the mandate for the connected wallet, the receipt and the keeper status for that token.
- `POST /api/order/prepare` returns the create transaction with the SPL approve and `create_mandate`.
- `POST /api/order/cancel` returns the `revoke` transaction.
- `POST /api/order/close` returns the `close_mandate` transaction.
- `POST /api/faucet` mints all five test tokens and the SOL drip.
- `POST /api/rehearse?mint=` is the labeled test trigger in Devnet tools.

The server prepares every transaction and the wallet signs. The server never holds the user's key. The client encoders and decoders are rebuilt against the new IDL, and the discriminator tests are updated.

The order index is `data/orders.json`, keyed by owner and mint, written on create and updated on exit, cancel and close. The chain is the source of truth. `npm run rebuild:orders` scans the program's mandate accounts and rewrites the index. The keeper reads the index; if the file is lost, the rebuild restores it from chain.

The supported list is `config/tokens.json` for the display metadata (symbol, name, decimals, color). It is cross-checked against the on-chain token configs at startup. A mismatch refuses the token with a visible reason. The app, the keeper and the faucet read the same list.

Data answers: the order data lives on chain; the local JSON is an index that survives restart and can be rebuilt from chain. There are no passwords. The backup is the chain plus the rebuild script. The wallet address is public on chain; there is no database of personal data.

## 8. The UI

`docs/UI-PLAN.md` carries the screens, states, copy and layout. The 27 fixes in `docs/UI-FIXES.md` are binding. The preview is reworked first, then the app. The copy rules stay: stop order, monitor, cancel; no protection, keeper or mandate in the UI; WIF, SOL, BONK, DOGE, PEPE and USDC with no test prefix or suffix; one devnet status; short muted captions; addresses under Details.

## 9. Tests

Program tests in LiteSVM, 24 or more: global config; token configs; price update by the keeper; wrong signer refused; stale price refused; future price refused; zero price refused; exit at the real price; slippage floor refused; pool insufficient; cap exceeded; wrong mint, pool or price account refused; revoke removes the delegate; exit after revoke refused; close after exit; reopen the same PDA; a second order on the same token; stale mandate id refused; replay refused; expiry refused. The old 16 tests stay green for the old program.

TypeScript tests: the encoders and decoders match the new IDL; the price math at 4, 5, 6, 8 and 9 decimals; the cap and the max order; the tokens list; the API routes; the order index rebuild. The current 39 tests plus the new ones.

End-to-end: the devnet sequence in section 10.

## 10. The devnet proof

1. Deploy the new program and print the program ID and the signature.
2. Run the setup and print the five token configs, mints, price accounts and pools.
3. Connect Phantom, run the faucet, show the five balances.
4. Create a $500 WIF order at the live price, show the approve and the mandate.
5. Force the labeled test trigger, show the receipt with the on-chain price, the token amount, the USDC out, the slot and the signature.
6. Create a SOL order, cancel it, show the delegate removed and the close.
7. Create a second WIF order after the close, show the same PDA reopened.
8. Show a refusal with the exact error: a stale price or an over-cap order.
9. Show the home with the five tokens and their states, the detail for two tokens, and the mobile view.
10. Run the tests and show the counts. Write the README and record the video.

## 11. The Paranoia Pass, Plan stage

Ranked by how badly it hurts to ignore:

1. The price writer is the trust root. A bug or a compromised keeper writes a bad price and the pool pays it. The checks are the keeper signer, the age, the wide band, the pool balance, the cap and the slippage, each with a test. The residual is the trusted server inside the band, which is the accepted devnet trade.
2. Cross-token account confusion. A wrong token config, pool, price account, mint or owner account could sell the wrong token or drain another pool. Every account is bound to the token config by seeds or checks, with a test for each mismatch.
3. Close and reopen race. A stale keeper retry could exit a new order on the same mandate address. The mandate id, the re-read before send and the status check cover it, with a test that creates, closes, reopens and sends a stale exit.
4. Decimal and rounding errors. The five real decimals differ. The math uses u128, multiplies before dividing, and is tested at 4, 5, 6, 8 and 9 decimals with a maximum amount.
5. The keeper is the only watcher. If it stops, the stop does not fire. The per-token liveness, the offline card, the restart policy, the alert and the hosting note are the answer. The devnet demo runs locally.
6. The free Pyth plan lacks three feeds. The server price is the path. The Pyth request can run in parallel. The price account is source-agnostic, so the swap later is small.
7. The faucet is a hot mint authority. A leak or abuse drains devnet SOL, not funds. The faucet uses a separate low-balance key, rate limits, small amounts and logs.
8. The supported list drifts. One `config/tokens.json`, the on-chain configs, a startup cross-check, and a refusal with a reason.
9. The local index is not the truth. The rebuild script scans the chain and restores it; the app also re-registers on connect.
10. Token-2022. Out of scope, classic SPL only, a clear refusal.
11. The old and new programs. One program ID constant, a startup check against the chain, the address under Details.
12. The first-screen stranger test, the M4 lesson. The no-wallet and active views are checked at 390, 1112 and 1440 before the app is called done.
13. Disk and WSL. Keep 10 GB free, clear `target/debug` when space is tight, check the key path, and record the WSL start in the runbook.
14. The Phase 3 failure layer is not built. The plan says so, the app is Phase 2 UI, and no tranche, SOL-first, priority fee or drill work is implied.

The drill on the top three:

- Price writer: the sub-problems are a compromised key, a wrong token price, a stale price, a future time, a zero price, a value inside the band but wrong, a pool with too little USDC and a cap that is too high. Each has a check or a test; the residual is the trusted server, which is the accepted devnet trade.
- Cross-token: the sub-problems are the wrong config, pool, price account, mint, USDC mint, pool owner, mandate owner and a reused PDA. Each is bound by seeds or checks, and each gets a test.
- Close and reopen: the sub-problems are a stale exit, a stale cancel, a duplicate create, a closed mandate read as active, a new mandate read as old, and a keeper retry after close. The id, the re-read and the status cover them, with a create, close, reopen and stale exit test.

## 12. Stages and gates

Stage 1, the program. The new crate, the accounts, the seven instructions, the price math, the 24 or more tests, the IDL and the client encoders. Gate: `cargo check` clean and all tests green.

Stage 2, devnet. The deploy, the setup, the five configs, the mints, the pools and the faucet script. Gate: the addresses and the balances printed, and one manual exit on one token.

Stage 3, the keeper. Multi-token, the heartbeat, the price update and the exit, the isolation, the index. Gate: a forced trigger on two tokens with the receipts.

Stage 4, the app. The API, the home, the detail, the actions, the states and the 27 fixes. Gate: the build, the tests, the browser at three widths, no console errors.

Stage 5, the proof. The end-to-end, the cancel, the close and reopen, the refusal, the docs and the video. Gate: the proof pack.

Each gate is run and shown, then logged in `APPROVAL-LOG.md`. No silent steps. If a change is needed mid-build, stop, explain, request approval, log it, then continue.

## 13. Out of scope

- Mainnet, real funds, custody.
- The Phase 3 execution layer: tranches, SOL-first routing, priority fees, failure drills.
- Jupiter or a real DEX route. The test pool pays the price; the mainnet route is a later build.
- Token-2022.
- Pyth for the three missing feeds, a paid plan, the hosted keeper, the product name, a mobile app and a browser extension.

## 14. Open decisions for the owner

1. The test cap of $1,000 per token and the $500 default order, recommended. The test pools hold $1,500 each.
2. The key move: copy the keeper key from WSL to a protected local path, gitignored, and point `VAULT_KEYPAIR_FILE` at it. Recommended; a security decision.
3. The product name: deferred; the UI uses a neutral placeholder.
4. The plan approval: the owner's yes, logged before any code.

## 15. The file map

- `docs/MULTI-TOKEN-PLAN.md`, this file.
- `docs/UI-PLAN.md`, the screens and states.
- `docs/UI-FIXES.md`, the 27 binding fixes.
- `docs/UI-COMPONENT-AUDIT.md`, the visual audit.
- `programs/guard/`, the new program.
- `programs/vault/`, the old proof, unchanged.
- `src/chain/`, the new encoders and decoders.
- `src/server/`, the multi-token API.
- `src/cli/keeper.ts`, the per-token keeper.
- `app/`, the home and detail.
- `config/tokens.json`, the display metadata.
- `data/orders.json`, the order index.
- `APPROVAL-LOG.md`, `DECISIONS.md`, `LESSONS.md`.