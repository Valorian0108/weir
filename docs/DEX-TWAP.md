# DEX TWAP

Date: 2026-12-08. Status: draft for owner review. No program code yet.

This document decides how WIF, BONK, DOGE and PEPE are priced when Pyth is not the source, and how the pool depth is measured for the liquidity guard. It is the companion to `docs/HIGH-DESIGN.md` and `docs/ORACLE-DECISION.md`.

## Why a TWAP

A spot price on a pool can be moved inside one transaction. An attacker can borrow, swap, push the price down, trigger the stop, buy the tokens back cheap, and restore the pool, all in one block. The program should not trigger on that.

A TWAP is the average price over a window. To move it, the attacker has to hold the price away from the true level for most of the window. That costs slippage and fees on every block, and it is visible on-chain. The five minute window with 30 second samples is the balance: long enough that a one block push is diluted, short enough that a real 20 percent drop is recognized within a few minutes.

The TWAP does not replace the order book. The sale still goes through Jupiter at the live price, and the 5 percent floor refuses a bad fill. The TWAP decides whether the stop is hit; the route decides the fill.

## The pools

The table is a snapshot from CoinGecko Onchain and the Solana mainnet RPC on 2026-12-08. The depths move. The config pins the pool address, the DEX program and the mints; the depth is read at run time, not stored from this table.

| Token | Pool | DEX | Pair | Depth | 24h volume | Role |
|---|---|---|---|---|---|---|
| SOL | `Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE` | Orca Whirlpool | SOL/USDC | $141.6M | $71.7M | Fallback and cross-check for the Pyth SOL feed |
| WIF | `EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKkirfPm5eyMx` | Raydium AMM v4 | WIF/SOL | $3.39M | $208k | Fallback and cross-check for the Pyth WIF feed |
| WIF | `D6NdKrKNQPmRZCCnG1GqXtF7MMoHB7qR6GU5TkG59Qz1` | Orca Whirlpool | WIF/SOL | $87.1k | $67.3k | Second WIF pool for the divergence check |
| BONK | `5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9` | Orca Whirlpool | BONK/SOL | $185.5k | $432.7k | Fallback and cross-check for the Pyth BONK feed |
| DOGE | `7s9GwyhHTmszPpzYtLaUDFW3LYfuS6XCnFWrGqUk5X4n` | Raydium CLMM | DOGE/USDC | $39.2k | $20.0k | Primary while the Pyth DOGE mailbox is stale |
| PEPE | `HBfkHGsEefSkLQqQz3xpLzUsA1EmaikfZ4Fni8empMUt` | Raydium CLMM | PEPE/SOL | $40.9k | $9.1k | Primary, because the Pyth PEPE mailbox is dead |

The alternative pools are noted but not used in version one:

- DOGE has a deeper Meteora DLMM pool at `4n9rkpKkPUGFquBh6UXqNYbaCNyBcFq9VwNbutwGX5d6`, DOGE/SOL, about $125.6k and $348.7k of 24 hour volume. It is deeper than the Raydium CLMM pool but it is a different pool type. Supporting Meteora adds a fourth layout. The recommendation is to keep Raydium CLMM for DOGE in version one and revisit Meteora after the audit.
- PEPE has a deeper Meteora DLMM pool at `HDojZeCdUee8nczxsc9MeiMKVF961HqEFeKEvHw74xVR`, PEPE/SOL, about $61.8k and $98.8k of 24 hour volume. The same trade-off applies.
- BONK has a Meteora DLMM BONK/USDC pool at `31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777`, about $185.9k. It is not needed because the Orca BONK/SOL pool is already the fallback for a Pyth-primary token.

The three DEX programs are pinned:

- Raydium AMM v4: `675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8`.
- Orca Whirlpool: `whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc`.
- Raydium CLMM: `CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK`.

The quote mints are USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` and wrapped SOL `So11111111111111111111111111111111111111112`.

## The price read

The program reads the pool account and the two vault token accounts directly. It does not call a DEX API at run time and it does not accept a price from the keeper.

### Raydium AMM v4

The pool state holds the base mint, the quote mint, the base vault and the quote vault. The two vaults are SPL token accounts. The price is the ratio of the vault balances, adjusted for the two mints' decimals:

`price_quote_per_base = (quote_amount / 10^quote_decimals) / (base_amount / 10^base_decimals)`.

The depth is twice the quote side in USD, because a balanced constant product pool holds roughly equal value on both sides. The program reads the quote side and doubles it. The doubling is a convention; the trigger uses the same convention for the high and the current depth, so the percentage is consistent.

### Orca Whirlpool

The pool state holds the two mints, the two vaults and the square root price as a 128 bit fixed point number with 64 fractional bits. The raw price of token A in token B is `(sqrt_price / 2^64)^2`. The program adjusts for the two mints' decimals and, if the quote is SOL, multiplies by the SOL/USD price.

The depth is the sum of both vaults in USD. That is the total value sitting in the pool, not the active liquidity at the current tick.

### Raydium CLMM

The layout is the CLMM analogue: the two mints, the two vaults and `sqrt_price_x64`. The raw price and the decimal adjustment are the same as the Whirlpool case. The depth is the sum of both vaults in USD.

### The SOL leg

WIF, BONK and PEPE pools are quoted in SOL. The program multiplies the pool price by the SOL/USD price before it compares anything to a dollar stop. The SOL leg is read from the Pyth SOL account, with the Orca SOL/USDC pool as the fallback. The SOL leg is cross-checked against the Orca pool: if the two differ by more than 2 percent, the token is refused. The leg is not a free variable that the keeper can set.

A USDC quoted pool, like DOGE/USDC and the SOL/USDC pool, needs no leg. The quote is one dollar by definition.

### The depth and the quote leg

For a SOL quoted pool, the depth in USD uses the same SOL/USD price as the token price. If the SOL leg is stale or diverges, the depth is also refused. The token is not priced with one leg and its depth with another.

## The TWAP

The program keeps a ring buffer of 32 samples per token in the `PriceHistory` account. The keeper calls `observe_price` every 30 seconds, and anyone can call it. Each sample stores the time, the slot, the spot price, the TWAP at that time, the depth and the source.

The TWAP is the time weighted average of the samples in the last 300 seconds. With a 30 second cadence, that is 10 samples. The minimum is 10. If the window has fewer than 10 samples, or a gap longer than 120 seconds, the history is not valid and the token is refused until the window refills.

The high is the maximum of the TWAP values since the order was created, not the maximum of the spot values. The 20 percent stop is measured from that high. The current TWAP is the trigger value. The order's high and the current TWAP use the same series, so the comparison is consistent.

The depth is sampled at the same time. The depth high is the maximum since creation. The 30 percent depth trigger is measured from that high.

## The two checks

The price trigger needs two `sync_mandates` calls at least 30 seconds apart, both with the TWAP at or below the sell price, with a new history sequence between them. The depth trigger needs the same for the depth.

The two checks are on-chain counters in the order. The keeper cannot pass a count or a timestamp. It can only call the sync, and the program reads the history. A single wick, a single bad sample or a single keeper call is not enough.

## The depth floor

The floor is 25,000 dollars of depth per pool for version one. The program checks it at order creation and at every observation. Below the floor, the token is refused rather than priced.

The floor is set against the per-order cap of 250 dollars and the 25,000 dollar total pilot. A 250 dollar order is about 1 percent of a 25,000 dollar pool, which is small enough that the order itself does not move the price much. It is not small enough that the pool is safe from a determined manipulator, which is why the two checks and the depth trigger exist.

The pilot tokens are SOL, WIF and BONK. They are all above 100,000 dollars of depth. DOGE and PEPE are available but flagged thin, and the owner can exclude them from the pilot until their Pyth mailboxes are pushed fresh or the owner accepts the DEX-only risk.

## The manipulation tests

These run in LiteSVM against the real account shapes, and then on a forked mainnet pool before the audit.

| Test | Setup | Expected |
|---|---|---|
| One block push | A large swap in one slot, then the true price | The TWAP barely moves, no trigger, the high does not jump |
| Sustained push | Hold the price 20 percent down for 5 minutes | The TWAP reaches the line, the two checks confirm, the route fills at or above the floor |
| Push and restore | Push down for 2 minutes, restore for 3 | The TWAP does not reach the line, no trigger |
| Liquidity withdrawal | Remove 30 percent of the quote side | The depth trigger confirms, the sale executes, the floor bounds the fill |
| Depth noise | A small add and remove inside 30 percent | No depth trigger |
| Stale Pyth | The Pyth publish time is older than 180 seconds | The DEX TWAP is used, the source flag says Dex |
| Missing both | Pyth stale and the pool below the floor | The token is refused |
| Wide confidence | Confidence above 1 percent | Refused |
| Divergence | Pyth and TWAP 3 percent apart | Paused and refused until they agree |
| SOL leg divergence | Pyth SOL and the Orca SOL/USDC pool 3 percent apart | The SOL quoted tokens are refused |
| Thin pool | Depth below 25,000 | Refused |
| Gap below floor | The route returns 4 percent less than the sell price | Refused, the order stays active |
| Route at floor | The route returns exactly the net floor | Passes |
| Route takes more | The route tries to take more than the order amount | Refused by the delegate and the balance check |
| Wrong destination | The route sends USDC to another account | Refused |
| Fee cap | The fee is set above 100 bps | Refused at config |
| Double exit | A second exit after a success | Refused |
| Revoke | The holder revokes the delegate | Refused, the order is Revoked |
| Expiry | The time passes the expiry | Refused, the order is Expired |

The push tests measure the capital needed to move each pool's TWAP 20 percent for five minutes. That number is the honest limit of the design. The doc does not invent it; the test reports it before the audit.

## The residual risks

- The vault balance is not the active liquidity in a CLMM. Out of range liquidity is counted in the depth but cannot trade at the current price. The depth can overstate the tradeable depth. Version one accepts this and states it. The audit decides whether to compute active liquidity from the tick arrays.
- The depth floor is a fixed dollar number, not a share of the pool. A pool at 26,000 dollars passes, a pool at 24,000 fails. The number is a policy choice, not a market fact.
- The five minute TWAP is slower than the spot. A violent drop can take a few minutes to confirm. The holder is still exposed during that window. The floor protects the fill price, not the decision time.
- The program reads the pool at the observation slot, not at the exit slot. The exit uses the same TWAP and the live route. A pool that moves between the observation and the exit is handled by the floor and the route, not by the TWAP.
- The DEX program can upgrade its pool layout. The adapter pins the layout version and the program ID, and the audit reviews the upgrade risk. A layout change is a program upgrade, not a silent config change.
- The Meteora pools are deeper for DOGE and PEPE, but they are not used in version one. The owner can add them after the audit if the thinner Raydium pools become a problem.

## The open inputs

- The TWAP window: 5 minutes recommended, or 10 or 30.
- The depth floor: 25,000 dollars recommended, or 50,000.
- The divergence: 2 percent recommended, or 1 or 3.
- The maximum price age: 180 seconds recommended, because the WIF and BONK mailboxes were 132 seconds old at the check.
- The Meteora support decision for DOGE and PEPE.
- The active liquidity upgrade for the CLMM depth.
- The exact pool addresses are pinned at the skeleton. The table above is the current best and is re-checked before the devnet proof.

## What this does not cover

- The Jupiter route and the balance checks. Those are in `docs/HIGH-DESIGN.md`.
- The Pyth entitlement and the Pro Compatible account table. Those are in `docs/ORACLE-DECISION.md`.
- The hosted keeper, the health endpoint and the external alert. Those are the next hardening item after the oracle and the high.
- The audit scope and the legal review. Those come after the code freeze.