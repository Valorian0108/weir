# Vault

**Status: Phase 3 app built and proven on devnet. Devnet only, no real funds.**

A non-custodial protection mandate for Solana tokens. The user keeps the token, approves a limited delegate, and sets a trailing stop and a liquidity guard. When the rule fires, the program can only swap the approved amount to USDC and send it back to the user. The user can revoke the mandate and the delegate in one transaction.

The first user is the owner. The proof story is a memecoin wallet that fell from over 1,000,000 naira to 150,000 naira.

## The app

One screen. The mandate on the left, the real WIF signal on the right, the keeper log and the on-chain receipt below. Phantom or Solflare on devnet. The server prepares unsigned transactions and the wallet signs; the keeper key never reaches the browser.

![The first screen](docs/screens/app-first-screen.jpg)

![An exit receipt](docs/screens/app-exit-receipt.jpg)

## How it works

1. The app checks the wallet and the envelope, and shows the exact cap and expiry before anything is signed.
2. The owner approves the program's authority PDA for a specific amount in the same transaction that creates the mandate.
3. A keeper watches WIF. After two confirmations it calls `execute_exit` with a minimum output.
4. The program checks the keeper, status, expiry, accounts, delegate and floor. It moves the approved tokens to the pool and the USDC to the owner.
5. The owner can revoke. The app closes the mandate and removes the SPL delegate in one transaction.

The program never holds the user's token. It can only move the approved amount, only to the pool, and only while the mandate is Active.

## Devnet proof

| Step | Signature |
| --- | --- |
| Program config | `27UAe3XWTer7Wn8yRWenUGvb571kbtQdUKaMKBhtVUmfUgHcUhrpXm1eobLhUVBarBFSN79iGatzNXfJZj55pgcB` |
| CLI arm and exit | `QEj3gPqDJ9CxCvAQ9UgdYPsBeo1MfC1xA4hDmtG9kqBicsK1Tz5vauxPiM4WpB3iEFEpYXCq9VYQh7n7fdpnZxX` |
| App arm, wallet A | `hZCrcxT74bbfMwcvV8yugWYv5KNTgot4H37oMBioY7wEPnp5ym27ceHHjXXCnrwyFeAJpbZ7WkS8dPxVBj9ggmu` |
| App rehearsal exit | `nw3iBbDaUHNCZLDfkS2Vtdtm9gWhxu9Y9mPprDABnPJA19rde9eJLYsMLsJmmRoxUgWAri8P5r6G6qgAVX1npUC` |
| App revoke, wallet B | `5vefUpeQVkyPdCiKr6oF2mde7MBzJqbaxr23sUMYnpesUytU1YsZkR5t3ZDTaLQJuShYK8osZPb4QysKdF86Rfk3` |

- Program `DabC6gdyG8uQokigNeu9DrdwPUxENJryQBwqN8UTzdbp`, live on devnet, 195,336 bytes.
- The CLI exit moved 5,000 VLT to the mock pool and 5,000 USDC to the owner, minimum 4,750. The pool and owner deltas cancel.
- The app's rehearsal exit at slot 530443662 did the same for a fresh wallet: 5,000 VLT sold, 5,000 USDC received, minimum 4,750.
- The app's revoke closed a second mandate, removed the SPL delegate and left all 5,000 VLT in the owner's wallet.
- The live WIF signal at the build: $0.1258, 24h high $0.1331, drawdown 5.5 percent, depth $3.63M, envelope OK, maximum position $4,506.
- The pool is a mock paying 1 USDC per VLT. The run proves the chain path, not a market result.
- Full record: `docs/PHASE-2.md` and `docs/PHASE-3.md`.

## Status

- Phase 0: complete. Charter, envelope, threat model, repository, ledger, approval log.
- Phase 1: the signal layer. 23 tests, the WIF backtest, the live signal, the depth collector.
- Phase 2: the program, the IDL, the client and the keeper executor. 16/16 LiteSVM tests and 39/39 TypeScript tests. Deployed and proven end to end.
- Phase 3: the app. Server-prepared transactions, wallet signing, the devnet faucet, the rehearsal exit, the revoke flow and the live keeper loop.
- Not yet: the owner's Phantom click, a hosted keeper, a live WIF breach firing the live loop, Jupiter, Token-2022, mainnet.

## Commands

```bash
npm install
npm run dev        # the app at http://localhost:3000
npm run keeper     # the live WIF keeper loop, separate process

npm test
npm run build

# the program and CLI proof
npm run e2e -- setup
npm run e2e -- run
npm run e2e -- status
npm run e2e -- refuse
```

The app reads `.env`. Keep the key outside the repo:

```bash
VAULT_RPC_URL=https://api.devnet.solana.com
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com
VAULT_KEYPAIR_FILE=/path/to/the/devnet/keypair.json
COINGECKO_API_KEY_FILE=/path/to/the/coingecko.env
```

A mainnet RPC is refused unless `VAULT_ALLOW_MAINNET=1`.

## Documents

- `docs/CHARTER.md`: the user, the promise, the envelope, the refusal.
- `docs/ENVELOPE.md`: the supported token and the exact numbers.
- `docs/THREAT-MODEL.md`: the assets, actors, trust boundaries and attack vectors.
- `docs/PHASE-2.md`: the program, the client, the devnet proof and the limits.
- `docs/PHASE-3.md`: the app, the architecture, the screenshots and the limits.
- `DECISIONS.md`: the ledger.
- `C:\Users\USER\call the world\VAULT-ARCHITECTURE-PLAN.md`: the full phased architecture.