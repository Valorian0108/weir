# PHASE 2

**Status: the mandate program is proven on LiteSVM and on devnet. 16/16 program tests, 39/39 TypeScript tests. Devnet only.**

## What is built

- `programs/vault`: the Anchor 1.2.2 program.
- `Config`: admin, keeper, token mint, USDC mint, pool token account, pool USDC account, cap, mock rate.
- `Mandate`: owner, owner token, mints, amount, destination, rule, expiry, created_at, status.
- `create_mandate`: checks the token account, the delegate, the amount cap, the destination and the expiry.
- `execute_exit`: checks the keeper, the status, the expiry, the bound token account, the pool accounts, the delegate and the slippage floor, then transfers the token to the pool and the USDC to the owner.
- `revoke`: the owner sets the status to Revoked.
- The Phase 2a mock pool: two SPL token accounts owned by the config PDA.
- `src/chain`: the typed client, instruction encoder, account decoder and the keeper's on-chain executor.
- `src/cli/devnet.ts`: the devnet setup, run, status and revoke proof.

## Proof

| Test | What it proves | Result |
| --- | --- | --- |
| `test_initialize_config` | The config stores the admin, keeper, mints, pools and cap | PASS |
| `test_create_mandate_and_exit` | The mandate is Active, the exit moves 100 tokens and 100 USDC, the status is Exited | PASS |
| `test_wrong_keeper_is_rejected` | A non-keeper gets `Unauthorized` | PASS |
| `test_low_min_out_is_rejected` | A keeper floor below the mandate slippage gets `SlippageExceeded` | PASS |
| `test_wrong_owner_token_is_rejected` | A different token account gets `WrongTokenAccount` | PASS |
| `test_revoke_then_exit_is_rejected` | An exit after a revoke gets `MandateNotActive` | PASS |

The full refusal matrix:

| Test | Refusal |
| --- | --- |
| `test_amount_over_cap_is_rejected` | `AmountOverCap` |
| `test_wrong_mint_is_rejected` | `WrongMint` |
| `test_wrong_destination_is_rejected` | `WrongDestination` |
| `test_missing_delegate_is_rejected` | `DelegateMissing` |
| `test_delegate_amount_low_is_rejected` | `DelegateAmountTooLow` |
| `test_expired_create_is_rejected` | `InvalidExpiry` |
| `test_expired_execute_is_rejected` | `MandateExpired` |
| `test_replay_is_rejected` | `MandateNotActive` |
| `test_wrong_pool_is_rejected` | `InvalidPool` |
| `test_non_owner_revoke_is_rejected` | `ConstraintSeeds` (Anchor 2006) |

- `cargo test -p vault --test test_mandate`: 16 passed, 0 failed, in 3.19s.
- Two harness facts: a non-owner revoke fails at the mandate seed check with Anchor code 2006 (`ConstraintSeeds`), not the has-one check. A replay with an identical transaction is `AlreadyProcessed` before the program runs, so the replay test pays the second transaction from the keeper to change the signature.
- The program `.so` is 195,336 bytes.
- The program ID is `DabC6gdyG8uQokigNeu9DrdwPUxENJryQBwqN8UTzdbp`; the deploy keypair is aligned.

## The client

- `src/chain/encoding.ts` builds the four instructions from the IDL. The client does not use the Anchor TypeScript client; the instruction set is small and the IDL is the source of truth.
- `tests/chain.test.ts` re-derives every discriminator from `sha256("global:<name>")`, `sha256("account:<name>")` and `sha256("event:<name>")`, compares them to `idl/vault.json`, and compares every account meta (order, signer, writable) to the IDL account list. 10 tests.
- `VaultClient.createMandate` puts the SPL approve and the program create in one transaction: the owner signs once, and the mandate does not exist without the delegate.
- `VaultClient.revoke` puts the program revoke and the SPL delegate revoke in one transaction: closing a mandate leaves no standing approval.
- `OnChainExecutor` implements the keeper's executor interface, so the keeper loop from Phase 2 drives the real devnet program without changes.
- Account decoding is checked against synthetic buffers in the tests and against the 200-byte on-chain accounts in the run.
- The `ExitExecuted` event is decoded from the program log, so the receipt comes from the program, not from the client's expectation.

## Deploy

- Program `DabC6gdyG8uQokigNeu9DrdwPUxENJryQBwqN8UTzdbp` deployed to devnet in slot 530432427.
- Data length 195,336 bytes. Program data account `3BWxXHQ7T9iHQzBBx7VPZ9d3VqP2sg1devE8BFUU1Gr1`. Upgrade authority `7QpaK7355fUrKKuKZrWs3ULRW7cH6S8c58eKuFpJ9T7Z`.
- Rent 0.503 SOL, paid from the devnet wallet.
- `anchor deploy --provider.cluster devnet`; the upgrade authority is `~/.config/solana/id.json`, symlinked to the funded devnet key.
- Explorer: https://explorer.solana.com/address/DabC6gdyG8uQokigNeu9DrdwPUxENJryQBwqN8UTzdbp?cluster=devnet

## The devnet end-to-end

| Step | Signature | Result |
| --- | --- | --- |
| Config init | `27UAe3XWTer7Wn8yRWenUGvb571kbtQdUKaMKBhtVUmfUgHcUhrpXm1eobLhUVBarBFSN79iGatzNXfJZj55pgcB` | config `7cDg...` live |
| Approve and create | `vAHcMWuxfFMUemttKpD5abobR3UNuMjxu27vkrduFXPEKmRz9yt7siUxB7xrUndCwfeW7RwF6nRGnvQ9khBU2ZK` | mandate `7PwP...`, authority `8DG8...`, 5,000 VLT delegated |
| Keeper exit | `QEj3gPqDJ9CxCvAQ9UgdYPsBeo1MfC1xA4hDmtG9kqBicsK1Tz5vauxPiM4WpB3iEFEpYXCq9VYQh7n7fdpnZxX` | 5,000 VLT to the pool, 5,000 USDC to the owner |
| Revoke proof | `CX5iue3PsCexD4LY2uP2PjFAwahi91rvY1QHcK7s9P1QWvBTag1nxuQBk5BYzrzRbhNiEJWbctKzptMYL2ETGvc` | mandate `A5iu...` revoked, delegate removed |

The exit receipt, decoded from slot 530435362:

- Mandate `7PwPPtHvasjgMnZn1MPJ3ecATvvarAYRem3BHFjTMDTk`, owner `7Qpa...`.
- Amount in 5,000.00 VLT. Amount out 5,000.00 USDC. Min out 4,750.00 USDC.
- Owner token balance 1,000,000.00 to 995,000.00 VLT. Owner USDC balance 0.00 to 5,000.00 USDC.
- Mandate status `exited`.
- Explorer: https://explorer.solana.com/tx/QEj3gPqDJ9CxCvAQ9UgdYPsBeo1MfC1xA4hDmtG9kqBicsK1Tz5vauxPiM4WpB3iEFEpYXCq9VYQh7n7fdpnZxX?cluster=devnet

The pool side is the exact mirror: 100,000.00 to 95,000.00 USDC and 10,000.00 to 15,000.00 VLT. The owner's deltas and the pool's deltas cancel under the 1:1 mock rate, which is a conservation check independent of the event.

The revoke proof, on a second owner `CoKy...`:

- Mandate `A5iuJK8tEWeTJTAA65Aft7bEPSurQD7usFUQKdTEwbXg` created with 100 VLT delegated.
- One revoke transaction closed the mandate and removed the SPL delegate. Status `revoked`, delegate `none`.
- An `execute_exit` simulation against the revoked mandate was refused by the program with `MandateNotActive` (6009).
- The second owner was a throwaway devnet key, deleted after the proof. The mandate is revoked and the chain record is the evidence; no key is needed to keep the proof.

The exit was a scripted rehearsal: the keeper saw a high of 1.00, a drop to 0.70 over three samples, fired on the second confirmation, and the mock pool paid 1 USDC per VLT. This proves the chain path, not a market result.

The first refuse run funded the second owner, but `confirmTransaction` threw `fetch failed` after the transfer landed. The retry read the balance, skipped the funding transfer and completed. A confirmation error is not an execution error; the step reads the chain before it acts. Filed in `LESSONS.md`.

## The dependency conflict

- A fresh `Cargo.lock` resolved Solana 4.4.2 against LiteSVM 0.15 and produced 53 compile errors inside `litesvm`, not in the vault program.
- The template `Cargo.lock` from Anchor 1.2.2 is the known-good graph.
- The direct error-crate dev-deps were removed; the custom error code is asserted through the debug string.
- The toolchain is 1.99.1; the workspace minimum is 1.98.1; `anchor-spl/idl-build` is enabled.

## The IDL

- `anchor idl build` passes with the 1.99.1 toolchain and `anchor-spl/idl-build`.
- `idl/vault.json` is the tracked artifact, 14,423 bytes.
- It exposes `create_mandate`, `execute_exit`, `initialize_config` and `revoke`; `Config` and `Mandate`; the `ExitExecuted` event; and errors 6000 to 6016.
- The two unchecked `authority` accounts are documented with `/// CHECK:`.

## What is not proven

- Token-2022 and a foreign token program. The program uses the legacy SPL Token program only.
- The real Jupiter CPI. Phase 2a uses the mock pool and a 1:1 rate.
- A 24/7 keeper process. The loop and the on-chain executor exist, but the runner is a CLI.
- The web app. There is no UI yet.
- The liquidity guard on real historical depth.
- Mainnet. No real funds, and no mainnet transaction.

## Known dependency risk

`npm audit --omit=dev` reports one high (`bigint-buffer`, a buffer overflow through `toBigIntLE`) and one moderate (`stream-json` through `jayson`, a DoS on crafted JSON) in the web3.js 1.98 tree. Both are in RPC data parsing, not in the instruction encoders or the signing path. The offered fixes are breaking and one would downgrade `@solana/spl-token` to 0.1.8, so they are refused for now. Revisit before any mainnet build.

## Next

1. The app: connect a wallet, show the envelope, create the mandate, show the delegate, show the keeper status and the receipt.
2. A live keeper data source from CoinGecko, replacing the scripted rehearsal with the real signal.
3. Jupiter quote and CPI to replace the mock pool in Phase 2b.