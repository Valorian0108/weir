# PHASE 1

**Status: the price-stop layer is proven. The liquidity guard is unit-tested and waiting on real depth history.**

## What was built

- `src/domain/types.ts`: the rule, envelope, snapshot, trigger and OHLCV types.
- `src/domain/envelope.ts`: the WIF envelope and the refusal check.
- `src/domain/trigger.ts`: the trailing stop, the liquidity guard, the two-check confirmation, the aggregate depth and the executable price.
- `src/data/coingecko.ts`: the Pro API client, the token-pool parser and the OHLCV parser.
- `src/backtest/replay.ts`: the price-stop replay and the drawdown event finder.
- `src/cli/signal.ts`: the live one-shot signal.
- `src/cli/backtest.ts`: the five-event backtest.
- `src/cli/collect.ts`: the depth collector, one-shot or every 30 seconds.
- `tests/`: 23 tests.
- `fixtures/wif-token.json`: a saved live response, used so the tests never depend on the network.

## Proof

- `npm test`: 23 of 23 pass.
- `npx tsc --noEmit`: clean.

### The backtest, WIF main pool, close-based hourly

| Event | Daily drop | Trail high | Fired at | Kept vs trail | Low after | Saved vs low |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-11-20 | 42.10% | $0.22 | $0.18 | 79.71% | $0.12 | +52.10% |
| 2026-08-01 | 25.52% | $0.18 | $0.14 | 77.61% | $0.14 | +5.87% |
| 2026-10-18 | 22.66% | $0.22 | $0.18 | 79.44% | $0.17 | +3.38% |
| 2026-09-15 | 18.52% | $0.23 | $0.18 | 79.38% | $0.17 | +6.33% |
| 2026-06-25 | 15.42% | $0.21 | $0.16 | 77.08% | $0.14 | +19.92% |

Average kept vs trail high: **78.64%**. Fired 5 of 5.

The honest reading: the stop exited above the eventual low in all five events, but the advantage ranged from 3.38 percent to 52.10 percent. It helps most in a sustained crash and least in a V-shaped recovery.

### The live signal, 2026-12-05

- Price: about $0.107.
- 24h high: about $0.14.
- Drawdown: 22.22 percent.
- Qualifying pools: $3,046,667.31 and $77,187.15.
- Envelope: OK.
- Maximum position: $3,859.36.
- Stop status: condition met; confirmation needs the collector.
- Liquidity: needs the collector; no depth history yet.

### The depth collector, 2026-12-05T16:09:21.567Z

- Price: 0.1073457719.
- Aggregate depth: $3,122,656.57.
- Qualifying pools seen: 2.
- Output: `data/depth.jsonl`, one line, exit code 0.

## Errors caught before they landed

1. **The exact-threshold bug.** A 20 percent drop computes as 19.999999999999996 in binary floating point, so the stop would not fire at the exact threshold. The engine now uses a 1e-9 percentage-point tolerance. Locked by test.
2. **The metric bug.** The first backtest compared the exit to the daily close peak, which made the results look better than the replay's own trail high. The report now uses the replay trail high and the low after the trigger.
3. **The scope bug.** `hourly` was declared inside a `try` and used outside it. The typecheck caught it. The variable is now declared before the block.
4. **The BOM bug.** The saved fixture was written with a UTF-8 BOM, and `JSON.parse` refused it. The fixture is clean, and the test reader strips a BOM defensively.
5. **The forced-exit bug.** `process.exit(0)` in the one-shot collector triggered a libuv assertion on Windows. The collector now sets `process.exitCode` and lets the loop drain. Exit code 0.

## What is not proven

- The liquidity guard on real historical depth. The OHLCV endpoint gives price and volume, not pool reserves over time. The collector starts the depth series now. Until it has enough history, the guard is unit-tested only.
- The 30-second live poll against the hourly backtest. The live stop may fire earlier or later.
- Fees, slippage beyond the price, failed transactions and priority fees.
- One token, five events. This is not a random sample and not a market.
- Mainnet execution. There is no program yet.

## Proof gate

The price-stop layer passes. The liquidity guard is pending the collector. Phase 2 does not start until the guard has either real depth history or a written decision to carry it as a known limitation.