# Vault

**Status: Phase 2 complete on devnet. Devnet only, no real funds.**

A non-custodial protection mandate for Solana tokens. The user keeps the token, approves a limited delegate, and sets a trailing stop and a liquidity guard. When the rule fires, the program can only swap the approved amount to USDC and send it back to the user. The user can revoke the mandate and the delegate in one transaction.

The first user is the owner. The proof story is a memecoin wallet that fell from over 1,000,000 naira to 150,000 naira.

## How it works

1. The owner approves the program's authority PDA for a specific amount on their own token account.
2. `create_mandate` binds that token account, the amount, the USDC destination, the trailing stop, the liquidity drop, the slippage cap and an expiry.
3. A keeper watches the token. After two confirmations it calls `execute_exit` with a minimum output.
4. The program checks the keeper, status, expiry, accounts, delegate and floor. It moves the approved tokens to the pool and the USDC to the owner.
5. The owner can revoke. The client closes the mandate and removes the SPL delegate in one transaction.

The program never holds the user's token. It can only move the approved amount, only to the pool, and only while the mandate is Active.

## Devnet proof

| Step | Signature |
| --- | --- |
| Config init | `27UAe3XWTer7Wn8yRWenUGvb571kbtQdUKaMKBhtVUmfUgHcUhrpXm1eobLhUVBarBFSN79iGatzNXfJZj55pgcB` |
| Approve and create | `vAHcMWuxfFMUemttKpD5abobR3UNuMjxu27vkrduFXPEKmRz9yt7siUxB7xrUndCwfeW7RwF6nRGnvQ9khBU2ZK` |
| Keeper exit | `QEj3gPqDJ9CxCvAQ9UgdYPsBeo1MfC1xA4hDmtG9kqBicsK1Tz5vauxPiM4WpB3iEFEpYXCq9VYQh7n7fdpnZxX` |
| Revoke proof | `CX5iue3PsCexD4LY2uP2PjFAwahi91rvY1QHcK7s9P1QWvBTag1nxuQBk5BYzrzRbhNiEJWbctKzptMYL2ETGvc` |

- Program: `DabC6gdyG8uQokigNeu9DrdwPUxENJryQBwqN8UTzdbp`
- Exit: 5,000 VLT in, 5,000 USDC out, minimum 4,750. Owner token 1,000,000 to 995,000; owner USDC 0 to 5,000. Mandate status `exited`.
- Revoke: a second mandate closed and its SPL delegate removed in one transaction. An exit simulation against it was refused with `MandateNotActive` (6009).
- The pool is a mock that pays 1 USDC per VLT. The run proves the chain path, not a market result.
- Full record: `docs/PHASE-2.md`.

## Status

- Phase 0: complete. Charter, envelope, threat model, repository, ledger, approval log.
- Phase 1: the signal layer. 23 tests, the WIF backtest, the live signal, the depth collector. See `docs/PHASE-1.md`.
- Phase 2: the program, the IDL, the client and the keeper executor. 16/16 LiteSVM tests and 39/39 TypeScript tests. Deployed to devnet and proven end to end.
- Not built yet: the app, a 24/7 keeper process, the Jupiter CPI, Token-2022 support, mainnet.

## Commands

```bash
npm test
npm run typecheck

# devnet (the keyfile stays outside the repo)
npm run e2e -- setup
npm run e2e -- run
npm run e2e -- status
npm run e2e -- refuse
npm run e2e -- all

# signal
COINGECKO_API_KEY_FILE=/path/to/.env node src/cli/signal.ts
COINGECKO_API_KEY_FILE=/path/to/.env node src/cli/backtest.ts
```

Set `VAULT_KEYPAIR_FILE` to use a different devnet key. Set `VAULT_RPC_URL` to use a different RPC; a mainnet URL is refused unless `VAULT_ALLOW_MAINNET=1`.

## Documents

- `docs/CHARTER.md`: the user, the promise, the envelope, the refusal.
- `docs/ENVELOPE.md`: the supported token and the exact numbers.
- `docs/THREAT-MODEL.md`: the assets, actors, trust boundaries and attack vectors.
- `docs/PHASE-2.md`: the program, the client, the devnet proof and the limits.
- `DECISIONS.md`: the ledger.
- `C:\Users\USER\call the world\VAULT-ARCHITECTURE-PLAN.md`: the full phased architecture.