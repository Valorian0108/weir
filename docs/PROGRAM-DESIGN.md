# PROGRAM DESIGN

**Status: draft. Pending the Anchor 1.2.2 template inspection. No program code yet.**

## The model

- The user keeps the token.
- The program's authority PDA is the SPL token delegate for a specific amount.
- The program has one money-moving instruction: `execute_exit`.
- The USDC goes to the user's token account.
- The user can revoke at any time.

## Accounts

### Mandate PDA

Seeds: `["mandate", owner, mint]`.

| Field | Type | Purpose |
| --- | --- | --- |
| owner | Pubkey | The user |
| owner_token | Pubkey | The exact protected token account |
| mint | Pubkey | The protected token |
| amount | u64 | The approved amount |
| destination | Pubkey | The owner's USDC token account |
| stop_bps | u16 | The trailing stop in basis points |
| liquidity_drop_bps | u16 | The liquidity guard in basis points |
| slippage_bps | u16 | The maximum slippage |
| expiry | i64 | The mandate expiry |
| created_at | i64 | The creation time |
| status | enum | Active, Exited, Revoked |
| keeper | Pubkey | The authorized caller |
| token_program | Pubkey | SPL Token or Token-2022 |
| bump | u8 | The PDA bump |
| created_at | i64 | The creation time |

### Authority PDA

Seeds: `["authority", mandate]`.

This is the delegate the user approves. It signs the token transfer and the Jupiter CPI.

### Config account

Seeds: `["config"]`.

Holds the admin, the keeper, the token allowlist and the per-token position cap. The cap is a share of the pool depth. The keeper updates the cap from CoinGecko data, and the program reads it at `create_mandate`. This is a trust point, documented.

## Instructions

### create_mandate

Args: `amount`, `stop_bps`, `liquidity_drop_bps`, `slippage_bps`, `expiry`.

Checks:

- The mint is in the allowlist.
- The amount is positive and at most the cap.
- The destination is the owner's USDC token account.
- The expiry is in the future.
- The token account is owned by the owner, the mint matches, and the token program matches.
- The token account delegate is the authority PDA.
- The delegated amount is at least the mandate amount.
- The status is Active.

### execute_exit

Args: `min_out` (the slippage floor), the route accounts.

Checks:

- The caller is the keeper in the config.
- The status is Active.
- The current time is at or before the expiry.
- The owner token account is the one bound to the mandate.
- The delegate approval is still valid.
- The amount is at most the mandate amount.
- The USDC destination is the owner's token account.
- The keeper's `min_out` is at least the mandate's slippage floor.
- The swap output is at least `min_out`.
- The status is set to Exited after the swap.
- An event records the trigger, the route, the amounts and the slippage.

The trigger proof is supplied by the keeper. The program enforces the destination and `min_out`, so a malicious keeper can trigger an early exit but cannot steal or exceed the slippage cap. This is the honest trust boundary.

### revoke

- The owner closes the mandate.
- The program sets the status to Revoked.
- The UI also sends the SPL `revoke` instruction, because only the token account owner can clear the delegate.

## The swap

Phase 2 has three options:

1. **Mock swap.** Transfer the test token to a test pool and transfer test USDC back. The pool is two normal SPL token accounts owned by the config PDA, with their addresses stored in the config. Proves the delegate, the destination and the constraints, not the market.
2. **Jupiter CPI.** The real route. Proves the real swap path. Devnet liquidity may be missing.
3. **Direct transfer.** Transfer the test token to a test USDC account. The simplest. Proves the delegate and the destination, not the swap.

Recommended: Phase 2a uses the mock swap to prove the program, then Phase 2b adds the Jupiter CPI. The demo labels the swap mode.

## The keeper

- Watches the pool and the executable quote.
- When the rule fires, builds the `execute_exit` transaction with the route and `min_out`.
- The keeper key holds SOL for fees, no custody.
- The program enforces the destination and the slippage.

## Constraint matrix

| Test | Expected |
| --- | --- |
| Unauthorized caller | reject |
| Caller is not the keeper | reject |
| Token account is not the bound one | reject |
| Wrong mint | reject |
| Amount over the mandate | reject |
| Destination is not the owner's USDC account | reject |
| Slippage over the cap | reject |
| Expired mandate | reject |
| Revoked mandate | reject |
| Delegate missing | reject |
| Delegate is the wrong PDA | reject |
| Delegated amount below the mandate | reject |
| Replay after an exit | reject |
| Wrong token program | reject |
| Token-2022 transfer hook | reject or not supported |

## Open questions

- The cap needs the pool depth. The config account is a trust point. A signed report or an onchain pool read is the trustless alternative, but it is more work.
- The trigger proof is supplied by the keeper. The program enforces `min_out`; that is the bound.
- The upgrade authority is a single key on devnet and a Squads multisig before mainnet.
- Jupiter CPI on devnet needs liquidity. If it is missing, use the mock swap for Phase 2 and document it.
- SPL Token first. Token-2022 later, only with known-safe extensions.