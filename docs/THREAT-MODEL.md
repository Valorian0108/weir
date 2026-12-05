# THREAT MODEL

## Assets

- The user's tokens.
- The user's USDC.
- The program's authority.
- The keeper's key.
- The API keys.

## Actors

- The user.
- The keeper.
- The program.
- Jupiter.
- The DEX pools.
- CoinGecko.
- The RPC provider.
- An attacker.
- A malicious token.

## Trust boundaries

- The program is the trust anchor for custody.
- The keeper is untrusted for custody. It can trigger, not redirect.
- The data sources are untrusted for truth, bounded by the slippage cap.
- The token is untrusted until checked.

## Attack vectors and mitigations

| Vector | Mitigation |
| --- | --- |
| Unauthorized caller | The program checks the mandate and the caller |
| Wrong token | The program checks the mint against the mandate |
| Amount over cap | The program checks the amount against the mandate |
| Wrong destination | The program checks the USDC destination is the owner's account |
| Slippage over cap | The Jupiter CPI minimum output |
| Reentrancy | Anchor's account model and the single instruction |
| Oracle manipulation | Multi-pool confirmation, Jupiter quote, and the slippage cap |
| Stale data | Fetch timestamps and a staleness check |
| Keeper key theft | The keeper has no custody power; the program limits the damage |
| Upgrade authority abuse | A multisig and a timelock before mainnet |
| Token-2022 transfer hook | Reject unknown extensions |
| Freeze authority | Reject tokens with a freeze authority |
| Honeypot | A pre-protection sell simulation |
| Pool drain | Multi-pool, tranches, position caps, and the refusal |
| Network congestion | Priority fees, Jito tips, retries |
| MEV sandwich | Slippage cap and protected routing |
| False trigger | Two-check confirmation and multi-pool data |

## The honest boundary

A malicious keeper can trigger an early exit within the slippage cap. It cannot steal. A bug in the program can lose funds. That is why the audit and the pilot exist.