# Oracle Decision

Date: 2026-12-08. Status: accepted by the owner with "ok all", revised after the on-chain account check.

## The short version

There are two different Pyth services, and they behave differently.

The paid Pyth Pro key is an off-chain subscription. It covers SOL and DOGE on this key. It does not cover WIF, BONK or PEPE. That is the REST and WebSocket side, used by the app and the keeper.

The on-chain Pyth price account is a public mailbox. Someone keeps filling it with signed prices, and any program can read it for free. The key does not control who fills the mailbox. At the check, the Pro Compatible mailboxes for SOL, WIF and BONK were fresh. The DOGE mailbox was about 22 hours old, and the PEPE mailbox was about 187 days old.

So the on-chain source is chosen by freshness, not by the key's entitlement list. The key still matters for the app display and for the keeper's price pusher, because the pusher needs the key to update a feed that is not sponsored.

## The two checks

### The paid key

`GET https://pyth.dourolabs.app/v1/symbols?entitled_only=true` returned 200 with SOL and DOGE only. The Pro price endpoint returned 200 for SOL and DOGE on both `real_time` and `fixed_rate@200ms`. WIF, BONK and PEPE are absent. Their Pyth Core feed IDs are real; the limit is the paid entitlement.

### The on-chain accounts

The Pro Compatible price feed account is a PDA under the push oracle program `pyt2F414BA6dPttK6RddPZUdHfapoBN24GL5wbrPCou`, with the seed `[shard_u16_le, feed_id]`, owned by the Pro Compatible receiver `rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp`. Shard 0 was checked on mainnet at 2026-12-08 14:53 UTC.

| Token | Feed ID | Pro Compatible account | Age at check | Price | Confidence | Key entitled |
|---|---|---|---|---|---|---|
| SOL | `ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d` | `7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE` | 2 seconds | $59.20678697 | 0.019% | Yes |
| WIF | `4ca4beeca86f0d164160323817a4e42b10010a724c2217c6ee41b54cd4cc61fc` | `9Sn9FVu6WpufA8yZFSRuxYyFgpBrhc5PpTgB3mq2DcsG` | 132 seconds | $0.12148261 | 0.034% | No |
| BONK | `72b021217ca3fe68922a19aaf990109cb9d84e9ad004b4d2025ad6f529314419` | `3nMpgBXnjBSDYupQQEVR7DZM65zkJCdKy1Up7nkqp99w` | 132 seconds | $0.0000019131 | 0.042% | No |
| DOGE | `dcef50dd0a4cd2dcc17e45df1676dcb336a11a61c69df7a0299b0150c672d25c` | `3sAaB6ndqk96bPN6wLC9ZsXCQaDzwUnCEBTA4aSJ1aVp` | 79,107 seconds (22 hours) | $0.04884602 | 0.029% | Yes |
| PEPE | `d69731a2e74ac1ce884fc3890f7ee324b6deb66147055249568869ed700882e4` | `Dy2e9ibAmWwCxCnbTXB3kTXyge3DTPud1dGdH98quiuH` | 16,162,035 seconds (187 days) | $0.0000029501 | 0.095% | No |

All five accounts were owned by the Pro Compatible receiver and decoded as `PriceUpdateV2` with a full verification level. The feed ID in each account matched the requested feed ID.

The original Pyth Core accounts were also checked. They were fresh for SOL (24 seconds) and stale for WIF (about 37 hours), BONK (about 3.7 days), DOGE (about 87 days) and PEPE (about 2.4 years). The live accounts for WIF and BONK are on the Pro Compatible program, not the original Core program. The new program should pin the Pro Compatible program IDs.

## The chosen source per token

The rule is freshness first, then the cross-check, then refusal.

| Token | Primary | Fallback | Cross-check | Why |
|---|---|---|---|---|
| SOL | Pyth Pro Compatible | Orca SOL/USDC TWAP | The Orca pool | The feed is fresh and deep; the pool is the liquid backstop |
| WIF | Pyth Pro Compatible | Raydium AMM v4 WIF/SOL TWAP | The Raydium pool plus the Orca WIF/SOL pool | The feed is fresh even though the key is not entitled; the pool is the deepest at about $3.39M |
| BONK | Pyth Pro Compatible | Orca BONK/SOL TWAP | The Orca pool | The feed is fresh; the pool is about $185k |
| DOGE | Raydium CLMM DOGE/USDC TWAP | The Meteora DOGE/SOL pool if it is added later | Pyth Pro Compatible when the keeper pushes it fresh | The Pyth mailbox is 22 hours old; the key is entitled, so the keeper can run the pusher |
| PEPE | Raydium CLMM PEPE/SOL TWAP | None in version one | None | The Pyth mailbox is dead and the key is not entitled; the pool is the only verified source |
| DEMO | Scripted devnet price | None | None | Clearly simulated, labeled in the app |

The WIF and BONK rows are the correction from the first pass. The key does not cover them, but the on-chain mailbox is being filled by someone else, and the program only cares that the price is fresh and verified. If the mailbox goes stale, the DEX TWAP takes over. If the owner upgrades the key to include WIF and BONK, the keeper can also push those feeds itself.

## The rule

- Each token config stores the primary source, the fallback source, the Pyth feed ID, the expected Pyth account, the DEX pool, the quote mint, the max price age, the max confidence, the max divergence and the depth floor.
- The program derives the Pyth account PDA from the feed ID and the pinned push oracle program, and requires the passed account to match. It checks the owner is the pinned receiver, the feed ID matches, the verification level is full, the publish time is within the max age, the confidence is within the max, and the price is positive.
- If the primary is fresh and confident, the program uses it. It also reads the fallback and refuses if the two prices diverge by more than the tolerance. The default tolerance is 2 percent.
- If the primary is stale or missing, the program uses the fallback if the fallback has a valid TWAP and the pool is above the depth floor. If the fallback is not valid, the token is refused.
- The high is tracked on-chain from the chosen source. The keeper cannot set a high above the source price. The residual is that the keeper can skip an update and make the line lower; the monitor health, the app's age display and the audit cover it.
- A token without a verified source is refused. The five real tokens are supported only while their source passes the freshness and depth checks.
- The paid key is never used by the on-chain program. It is used by the app for display and by the keeper's price pusher for the entitled feeds. The on-chain read is free and public.
- The owner can upgrade the Pyth plan for WIF, BONK and PEPE later. That changes which feeds the keeper can push, not the program.

## The parameters to settle

These are inputs for `docs/HIGH-DESIGN.md` and `docs/DEX-TWAP.md`:

- The TWAP window. The current recommendation is 5 minutes with a 30 second sample.
- The depth floor. The current recommendation is $25,000 per pool.
- The maximum price age. The current recommendation is 180 seconds, because the WIF and BONK mailboxes were 132 seconds old at the check.
- The maximum confidence. The current recommendation is 1 percent.
- The maximum divergence. The current recommendation is 2 percent.
- The Meteora support decision, for the deeper DOGE and PEPE pools.

## Open inputs

- The Pyth plan upgrade for WIF, BONK and PEPE, if the owner wants the keeper to push those feeds when they are not sponsored.
- The audit budget cap and the legal jurisdiction, which are the only external inputs still outstanding from the seven decisions.