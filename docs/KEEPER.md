# KEEPER

**Status: design draft. No keeper code yet.**

## The loop

1. Fetch the token pools from CoinGecko.
2. Check the envelope: two qualifying pools, each above the floor.
3. Compute the aggregate depth.
4. Get the executable quote: Jupiter on mainnet, or the mock rate on devnet.
5. Evaluate the trigger: trailing stop plus liquidity guard, two checks.
6. If it fires, build `execute_exit` with `min_out`.
7. Send the transaction with a priority fee.
8. Confirm, log the signature, alert.
9. If it fails, retry with a fresh quote, at most three times, then alert.

## The key

- A hot wallet with SOL for fees.
- No custody. The program enforces the destination and the slippage.
- `.env` only. Never logged. Never in the repo.

## The trigger

- Poll every 30 seconds.
- The trailing high is computed by the keeper from the price series since the mandate was created.
- The liquidity guard is the aggregate depth drop over 15 minutes, confirmed twice.
- The executable price is the Jupiter quote for the position size.

## The transaction

- `execute_exit(min_out)`.
- Accounts: config, mandate, owner, authority, owner_token, destination, pool_token, pool_usdc, token_program.
- `min_out = expected_out * (1 - slippage_bps / 10000)`.
- Priority fee: dynamic.

## The failure states

- Quote fail: retry, then alert.
- Slippage breach: abort, alert.
- Congestion: raise the priority fee, retry.
- Keeper offline: heartbeat alert.
- Stale data: skip the check, alert.

## The mock mode

- Phase 2a: the config stores a mock rate. The keeper computes `min_out` from it. The UI labels the fill as test.
- Phase 2b: the Jupiter CPI. The quote is real.

## The metrics

- Trigger count.
- Exit success rate.
- Average slippage.
- Time to exit.
- False trigger rate.
- Keeper uptime.

## Open

- Where the trailing high lives: the keeper or the program.
- The trigger proof: the keeper is trusted for the trigger, bounded by `min_out`.
- The keeper redundancy: two instances and a leader lock.