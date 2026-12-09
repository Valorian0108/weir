# Weir

**Status: the hardened Weir program is live on devnet. Devnet only, test tokens, no real funds.**

Weir is a non-custodial stop order for Solana tokens. The holder keeps the token, approves a limited delegate, and a keeper sells to USDC when the on-chain price falls 20 percent from its high or the pool loses 30 percent of its depth. The program can only move the approved amount, only to the holder's USDC, only after the on-chain trigger, and only above the holder's floor.

The product name is Weir. The feature noun is stop order.

![The Weir app](docs/screens/entry-1440.png)

![The stop order, the monitor and the receipt](docs/screens/detail-1440.png)

## Why

The first user is the owner. The proof story is a memecoin wallet that fell from over 1,000,000 naira to 150,000 naira because nobody sold on the way down. The stop order is the tool that would have sold.

## What it does

1. The holder picks a token, an amount, a stop and an expiry. The app shows the exact delegate amount, the stop price and the floor before anything is signed.
2. The holder signs two instructions in one transaction: the SPL approve for the per-order authority PDA, and the create mandate. The high is the current on-chain TWAP.
3. The keeper observes the price and the depth every 30 seconds. The program keeps a five minute TWAP, a high that only rises, and a depth high. The holder can revoke at any time.
4. The price trigger fires when the TWAP is at or below 20 percent below the high for two confirmations at least 30 seconds apart. The depth trigger fires the same way at 30 percent below the depth high.
5. The keeper fetches the Jupiter route at exit time and calls the exit. The program checks the route against the bound accounts and the balances.
6. The holder can close the order after it exits or is revoked. The close returns the rent and removes the delegate.

The program does not custody the holder's token. On devnet the test pool is a program-owned mock; on mainnet the route is Jupiter. The delegate is the per-order authority PDA and the allowance is the exact order amount.

| Rule | Value |
| --- | --- |
| Price stop | 20 percent below the high TWAP |
| Depth stop | 30 percent below the high depth |
| Confirmations | two samples at least 30 seconds apart |
| TWAP | five minutes, 30 second samples |
| Maximum price age | 180 seconds in the design, 60 seconds on devnet |
| Floor | 5 percent below the sell price, on the holder's net |
| Fee | 50 bps of the gross USDC out |

## Deployed on devnet

| Item | Address |
| --- | --- |
| Program | `FptVPSoCZAes8hqZxa7bjByth7NvPoXkQzeCSqViYR5H` |
| Deploy slot | 531210169 |
| Upgrade authority | `7QpaK7355fUrKKuKZrWs3ULRW7cH6S8c58eKuFpJ9T7Z` |
| Global config | `6LYEbw2azpWsQz526CZzubTM8zVN9BYuziTwwSMxD41Y` |
| Treasury | `9bhKDRmM71uwJeTGKig9KX93tPoFy7J85ZaZgLVKnjH2` |
| Test USDC | `FAMMPE1KqAqLNwRxU2sgVki6y2722L2VSpVDWpVcdifs` |

The six token configs and test pools are in [`config/weir-devnet.json`](config/weir-devnet.json). Each test pool was funded with 1,500 test USDC. The tokens are WIF, SOL, BONK, DOGE, PEPE and DEMO.

## Devnet proof

| Proof | Value |
| --- | --- |
| First WIF smoke | 100 WIF sold for 9.207145 USDC net, fee 0.046267, exit `2LFFfj1FHwBTYTLWcvHLXFr66gkz3Kr61JpTCSDBApnHYU6zAfkxzLD8Bws3eWfKZusDoeQkuAZ7iWYUpijep1BW`, slot 531211834 |
| First app sale | 600 DEMO sold for 382.08 USDC net, fee 1.92, order `AeGAjZt9EzQufiif7dAGSh9kSsoipUfpgE9QYkLMehYs`, exit `h17WbkXVBJbUu6Ymc8YNZEk3Xt81s2jAJ9G7crmRGSA94gYHTx7xK9gScUYau9YJyDrfgXeVvKd43b6FDgqdkJb`, slot 531244860 |
| Jupiter fork | 2,000 WIF sold for 228.760459 USDC net, fee 1.149550, gross 229.910009, through Raydium WIF/SOL and PancakeSwap SOL/USDC |
| Oracle instruction | the real WIF Pyth account at 0.12145447 with nine decimals, then the DEX fallback when the Pyth is stale |

The devnet sales use the scripted price source, with the keeper pushing the price to the stop. The program, the test pools and the receipts are the real devnet path. The real market route is the Jupiter fork proof.

The Jupiter fork test runs the real Jupiter program, the real Raydium, Orca and PancakeSwap programs, and the real route accounts. The direct test and the weir CPI test both pass. The holder never signs the exit; the order authority PDA is the only signer inside the Jupiter CPI.

## Tests

| Suite | Result |
| --- | --- |
| `cargo test -p weir` | 56 of 56 |
| `cargo test -p guard` | 37 of 37 |
| `npm test` | 63 of 63 |
| `npm run typecheck` | clean |
| SBF builds | `weir` and `mock_jupiter` pass with no stack overflow |

The `weir` suite is 20 library tests, 33 LiteSVM program tests, the direct Jupiter route, the weir Jupiter CPI, and the real oracle instruction. The fork fixtures are fetched with the scripts and are not committed as binaries.

## The app

The app is one screen. The token list on the left; the selected token, the chart, the stop order, the monitor, the receipt, the Activity and the Details on the right. The order, cancel and close transactions are prepared unsigned for the wallet. The exit is signed by the keeper. The keeper key never reaches the browser.

The app runs the hardened Weir path when `WEIR_APP=1`. Without the flag it runs the earlier guard proof at `5cEnq...` and the old devnet data. The mainnet deployment is planned to hide the faucet, the DEMO token and the test exit. The faucet is already disabled with `VAULT_FAUCET=0`; the mainnet token file will omit DEMO. The UI hide for the test exit and the DEMO token is part of the mainnet work, not built.

## Quick start, devnet

Prerequisites: Node 24 or newer, npm, a devnet RPC, a CoinGecko key, and the keeper/admin keypair. The program is already deployed on devnet; run the deploy step only for a fresh deployment.

```bash
npm ci
npm run build

# One time for a fresh devnet deployment: create the global config, the token
# configs, the test pools and the histories. It is safe to run again; it skips
# what exists, tops up the pools and seeds the histories.
npm run setup:weir

# The keeper, in one terminal.
npm run keeper:weir

# The app, in another terminal.
npm run start
```

The app is at `http://localhost:3000`. Connect Phantom or Solflare on devnet and use the faucet to get the test tokens.

`.env`:

```bash
VAULT_RPC_URL=https://devnet.helius-rpc.com/?api-key=...
VAULT_KEYPAIR_FILE=/path/to/the/keeper-keypair.json
# or, for a host: VAULT_KEYPAIR_JSON=[...]
COINGECKO_API_KEY=...
WEIR_APP=1
VAULT_FAUCET=1

# optional alert channel
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
```

A mainnet RPC is refused unless `VAULT_ALLOW_MAINNET=1`. Do not set it before the audit, the legal memo and the multisig.

The deploy, if you need to redeploy the program:

```bash
bash scripts/weir-deploy.sh deploy
```

## Commands

```bash
# the app and the keeper
npm run dev            # the app in development
npm run build          # the production build
npm run start          # the production app
npm run setup:weir     # the devnet config, pools and histories
npm run keeper:weir    # the Weir keeper
npm run typecheck
npm test

# the Rust suites
cargo test -p weir
cargo test -p guard

# the SBF builds
cargo build-sbf --manifest-path programs/weir/Cargo.toml --sbf-out-dir target/deploy
cargo build-sbf --manifest-path programs/mock-jupiter/Cargo.toml --sbf-out-dir target/deploy

# the fork fixtures, only for the Jupiter fork tests
node scripts/fetch-jupiter-fork-route.mjs
bash scripts/fetch-fork-programs.sh
node scripts/trim-program-dumps.mjs

# the hosted keeper, local
npm run build
PORT=3001 node --env-file=.env scripts/start-hosted.mjs
```

The fork test programs are 5 MB of `.so` files and are gitignored. The tests skip when the fixtures are absent. The `test_weir_oracle` fixture uses the mainnet account bytes in `programs/weir/tests/fixtures/mainnet-accounts.json`.

## The program

The hardened program is `programs/weir`. It has nine instructions:

- `initialize_global_config`, `initialize_token_config`
- `create_mandate`, `observe_price`, `sync_mandates`
- `execute_exit`, `revoke`, `expire`, `close_mandate`

The accounts are the global config, the token config, a zero-copy price history ring of 32 samples, the mandate, the per-order authority PDA, and the test pool token and USDC accounts. The exit has two branches: the fixed test pool for devnet and the Jupiter CPI for the real route.

The program checks the trigger, the two confirmations, the expiry, the delegate, the exact owner token delta, the destination net, the treasury fee, the exact 50 bps, the net floor, the pinned Jupiter program and the bound accounts. The route data and the route accounts are untrusted. The balances are the truth.

The full design is in [`docs/HIGH-DESIGN.md`](docs/HIGH-DESIGN.md).

## The oracle

On mainnet the primary source is the Pyth Pro Compatible account. On devnet the token configs use the scripted source, with the keeper writing the price, because the test mints have no real Pyth feeds. The real Pyth and pool path is tested against the mainnet account bytes and is the mainnet configuration. The program checks the account owner, the feed ID, the full verification, the age, the confidence and the price. SOL, WIF and BONK have fresh on-chain accounts. DOGE and PEPE use the DEX TWAP, with the Pyth account as a cross-check when it is fresh.

The WIF, BONK and SOL pools are read from Raydium AMM v4, Orca Whirlpool and Raydium CLMM. The pool vaults are matched by key, the token mint can sit on either side, and the SOL leg converts the SOL price to USD. The thin pool is refused. The stale primary falls back to the DEX price, and the stale fallback is refused.

The full source table is in [`docs/ORACLE-DECISION.md`](docs/ORACLE-DECISION.md) and the TWAP and depth design is in [`docs/DEX-TWAP.md`](docs/DEX-TWAP.md).

## The Jupiter route

The route comes from the keyless Jupiter Swap V2 `build` endpoint. The quote sets `platformFeeBps` 50, the treasury as the fee account, the holder's USDC as the destination, and the holder as the taker. The keeper replaces the holder in the transfer authority position with the order authority PDA, loads the address lookup tables, builds a v0 transaction, and adds the compute budget. The program pins the Jupiter program and checks the balances.

The direct route test and the weir CPI test run on a mainnet fork with the real programs and accounts. The route is dynamic, so the keeper fetches it at exit time. The keyless rate limit is 30 requests per minute, enough for one exit per order.

## The keeper

The keeper observes every token every 30 seconds, syncs the mandates, and exits when the on-chain counts confirm the trigger. It uses HTTP polling for confirmations, not the WebSocket, because the WebSocket can time out. It writes its state to `data/weir-keeper.json`. The app writes the stored receipts and the activity.

The history is valid for 60 seconds and resets after a 120 second gap. A fresh keeper needs ten samples per token, about five minutes, before an order can be created.

## The hosted keeper

The hosted configuration is ready and not yet deployed. It runs the app and the keeper in one Railway service, with a volume at `/app/data`, a health check at `/api/weir/health`, and an optional Telegram alert. The keeper restarts itself after a crash, and the health check returns 503 when the keeper is stale.

The files are [`railway.json`](railway.json), [`scripts/start-hosted.mjs`](scripts/start-hosted.mjs), and the guide is [`docs/HOSTED-KEEPER.md`](docs/HOSTED-KEEPER.md). The Telegram alert is optional; without it the keeper logs the alert.

## Security model and limits

- The holder keeps the token. The authority PDA is a delegate for the exact amount. The holder can revoke at any time.
- The admin can initialize the config and the token configs. There is no withdraw, no fee change, no treasury change and no pause instruction. The `paused` field is unreachable today. The kill switch is stopping the keeper plus the holder revoking. A pause instruction behind the multisig is an open owner decision.
- The upgrade authority is a single key today. A multisig is required before mainnet.
- The oracle is two checks with a TWAP and two confirmations. A pump before the order can raise the high; the depth check is the second guard. The residual risk is documented in the matrix.
- The route is untrusted. A malicious route can waste compute or fail, but it cannot move more than the delegate amount, pay anywhere but the bound destination and treasury, or return less than the floor.
- The fee is 50 bps of the gross and the floor is on the holder's net. The fee cannot be changed after init.

Limits:

- Devnet only. The test tokens are worth zero. No real funds.
- The DEMO token is a devnet simulation, and its price drops once. The mainnet app will hide it.
- The hosted keeper is not deployed yet.
- The remaining adversarial items are the oracle confidence, future timestamp and divergence refusal tests, the pause decision and the wallet display review.
- The independent audit, the legal memo, the multisig and the pilot are the mainnet gates. No mainnet and no real funds before them.

The matrix and the open items are in [`docs/ADVERSARIAL-MATRIX.md`](docs/ADVERSARIAL-MATRIX.md).

## The pilot

The planned pilot is three tokens, SOL, WIF and BONK, with $250 per order, a $25,000 total cap, 50 invited users and two weeks. The fee is 0.5 percent of the USDC out. DOGE and PEPE are supported but thin. The pilot waits for the audit, the legal memo and the multisig.

## Repository

```
programs/weir         the hardened program
programs/guard        the earlier five-token devnet proof, 5cEnq...
programs/mock-jupiter the mock swap for the LiteSVM tests
programs/vault        the first single-token proof, DabC...
src/weir-chain        the client, the encoders, the decoders and the Jupiter route
src/server/weir       the app state, prepare, exit, store and alerts
src/cli               the setup, keeper, smoke, seed and exit helpers
app/                  the Next.js app and the /api/weir routes
config/weir-devnet.json the devnet addresses
scripts/              the deploy and fork fixture scripts
tests/                the TypeScript tests
docs/                 the design, the matrix, the hosted keeper and the history
```

## Documents

Current design:

- [`docs/HIGH-DESIGN.md`](docs/HIGH-DESIGN.md): the accounts, the instructions, the exit constraints and the threats.
- [`docs/ORACLE-DECISION.md`](docs/ORACLE-DECISION.md): the Pyth entitlement, the on-chain freshness, the fallback.
- [`docs/DEX-TWAP.md`](docs/DEX-TWAP.md): the pools, the TWAP, the depth and the manipulation cases.
- [`docs/ADVERSARIAL-MATRIX.md`](docs/ADVERSARIAL-MATRIX.md): the threat matrix, the tests and the open items.
- [`docs/HOSTED-KEEPER.md`](docs/HOSTED-KEEPER.md): the Railway service, the health check and the alerts.
- [`docs/MULTI-TOKEN-PLAN.md`](docs/MULTI-TOKEN-PLAN.md): the five tokens and their feeds.
- [`docs/UI-PLAN.md`](docs/UI-PLAN.md), [`docs/UI.md`](docs/UI.md), [`docs/UI-FIXES.md`](docs/UI-FIXES.md) and [`docs/UI-COMPONENT-AUDIT.md`](docs/UI-COMPONENT-AUDIT.md): the glass interface.
- [`DECISIONS.md`](DECISIONS.md): the ledger, V4-01 to V5-19.

History, the earlier Vault and Guard proofs:

- [`docs/CHARTER.md`](docs/CHARTER.md), [`docs/ENVELOPE.md`](docs/ENVELOPE.md), [`docs/THREAT-MODEL.md`](docs/THREAT-MODEL.md)
- [`docs/PHASE-0.md`](docs/PHASE-0.md) to [`docs/PHASE-3.md`](docs/PHASE-3.md), [`docs/PROGRAM-DESIGN.md`](docs/PROGRAM-DESIGN.md), [`docs/TEST-PLAN.md`](docs/TEST-PLAN.md), [`docs/KEEPER.md`](docs/KEEPER.md)

The earlier `DabC...` single-token proof and the `5cEnq...` five-token proof stay on chain. The Weir program is the hardened path. The old app path remains behind `WEIR_APP=0`.

