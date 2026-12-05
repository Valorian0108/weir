# ENVELOPE

The set of conditions where the app can keep the promise. Outside it, the app refuses.

| Field | Value |
| --- | --- |
| Token | WIF |
| Mint | `EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm` |
| Decimals | 6 |
| Pools | The top pools by depth, verified in Phase 1. Raydium, Orca, Meteora and others. |
| Stop | 20 percent trailing from the highest price since protection start |
| Liquidity guard | 30 percent drop in aggregate top-pool depth over 15 minutes, or below the floor |
| Maximum position | 5 percent of the smallest top pool's depth |
| Slippage cap | 5 percent |
| Confirmation | Two checks, 30 seconds apart |
| Executable price | Jupiter quote for the position size |
| Exit | Tranches, SOL first, then USDC; USDC to the user's wallet |
| Refusal | Any token, position, or pool outside the table |

The numbers are demo defaults. The user can change them per mandate later. The architecture is token-agnostic.