# UI Plan

Status: DRAFT, part of the multi-token plan. Date: 2026-12-07.
The 27 fixes in `docs/UI-FIXES.md` are binding. This plan adapts them to the token list and the token detail.

## 1. The one sentence

The screen should make one instruction obvious: if this token falls to your line, sell this amount and put the money in your wallet. Everything on the page answers a question about that instruction, and nothing on the page uses the internal words.

## 2. The visual law

The Daylight Console, as audited in `docs/UI-COMPONENT-AUDIT.md`. A pale daylight field, glass chrome for the header and the deck, a solid deck surface, 24px deck radius, Manrope for the interface, IBM Plex Mono for numbers and addresses, cobalt for the primary action, amber for monitoring, red for reached or refused, green for completed. No serif, no paper texture, no dark terminal. The page reads as a tool, not a landing page.

## 3. The two levels

The app has a home and a token detail. The home is the list of five supported tokens. The detail is one token with its order, its monitor and its receipt. The user never sees a marketing page between them.

## 4. The home

**No wallet.** The header carries a neutral mark, one devnet status and Connect. The title states the job: "Stop losses on your tokens." The subline: "Connect a wallet to set a stop order. You keep the token until it sells. You can cancel anytime." Below it, the five tokens with live prices, the 24h move and the pool. The rows are read-only. The only action is Connect.

**Wallet connected.** The same list, now with the wallet balance and the order state per token. Each row shows the symbol, the price, the 24h move, the balance, the state chip and a chevron. The faucet is one action above the list: "Get test tokens", with the quiet line "Adds all five to your wallet. Devnet only, worth zero." One faucet gives every supported token.

**The row states.** No order: "Set a stop order." Monitoring: "Monitoring" and the sell price. Completed: "Sold" and the USDC out. Cancelled: "Cancelled." Offline: "Monitor offline" in amber. Expired: "Ended" and the date.

The list order is fixed: WIF, SOL, BONK, DOGE, PEPE. The state chip carries the variation. The list is not sorted by balance or by state, so the user always knows where a token sits.

## 5. The token detail

The detail opens from a row and has a back link to the tokens.

**The header.** The symbol, the name, the live price, the 24h move and the pool. The price and the pool are mono. The token's small prices (BONK, PEPE) use enough decimals to be readable, for example $0.000001924, never $0.00.

**The market strip.** The price, the highest price in the last 24 hours, the drop from that high, and the pool. The strip is evidence, not a chart. The numbers are live.

**The order card.** This is the one place the user acts.

- No order: "Set a stop order for WIF." The amount input in WIF, with the USDC value under it. The max button. The four rules as plain sentences. The primary action "Set stop order." The permission line: "You keep the WIF. You can cancel anytime."
- Monitoring: "Monitoring WIF" with the live pulse. The subline "A live monitor checks WIF every 30 seconds." The amount, the sell price and the four rules. The primary action is Cancel, with a confirm that explains the permission.
- Completed: the receipt, then "Close order" and "Set a new order."
- Cancelled: "Cancelled. The permission is removed." Then "Close order" and "Set a new order."

The four rules, in the owner's plain meaning:

1. "Sell if WIF falls 20 percent from its highest price."
2. "Sell if WIF's pool loses 30 percent of its depth."
3. "The most price loss the sale will accept is 5 percent."
4. "The order stops watching on 14 Dec 2026."

The exact dates and numbers come from the order. The labels stay short; the sentences carry the meaning. The internal words (trailing, liquidity, slippage, expiry) never appear.

**The monitor card.** "Monitoring WIF" with a pulse, "Checked 12 seconds ago", and the two readings that matter: the drop from the high and the pool drop. The help line is the owner's: "It waits for two checks in a row before it sells." Offline, the card says "Monitor offline" and shows the last check. The card never says the position is safe when the monitor is down.

**The receipt.** "Sold 4,043 WIF for 500 USDC." The price, the time, the signature link and the slot. The receipt is the proof, not a celebration.

**The activity.** The last events for this token, plain: the order set, the checks, the sale, the cancel, the close. The label is "Activity."

**The details.** Closed by default. The mint, the wallet token account, the order account, the program, the price account, and the last on-chain price with its time. These are the addresses the owner asked to keep out of the main copy.

## 6. The states

The app has explicit states, and each one says what it is:

- No wallet.
- Wallet, no order.
- Preparing: the button is busy and cannot be pressed twice.
- Monitoring.
- Selling: the exit is in flight, the cancel is disabled, the pulse continues.
- Completed: the receipt and the close.
- Cancelled: the permission is removed and the close.
- Refused: the exact reason, in plain words, with a retry. Stale price, over the maximum, the pool is short, the sale would be below the line, the order has ended.
- Offline: the monitor is offline, the last check is shown, no false reassurance.
- Expired: the order ended on the date, the close is offered.

The first page is the entry state, not an active order. The no-wallet and no-order views come before Monitoring, as the owner fixed.

## 7. The copy

Use: stop order, monitor, cancel, close, set a new order, sell price, permission, pool, highest price, amount, USDC, WIF, SOL, BONK, DOGE, PEPE.

Avoid: protection, keeper, mandate, vault, oracle, delegate, slippage, liquidity, trailing, drawdown, program, protocol, dApp.

The labels are WIF, SOL, BONK, DOGE, PEPE and USDC, with no test prefix or suffix. The devnet status appears once in the header, and the README and the explorer carry the rest of the evidence. The body copy is a short muted line plus "How it works", not a paragraph. The addresses stay under Details. The test trigger stays in Devnet tools, labeled as a test.

The amount is the only thing the user types. The screen shows the token amount and the USDC value at the live price, so the user sees both the token and the money.

## 8. The layout

Desktop at 1440 and 1112: a two-column shell, the token list at 360 to 400 pixels on the left, the detail flexible on the right, the header across both. The deck is glass, the action sits in it, and the deck is at the bottom of the detail.

Mobile at 390: the list is the home, the detail is a full page with a back link, the deck sticks to the bottom and the primary action is within thumb reach. No horizontal scroll at 390, 1112 or 1440.

The pulse is a small live dot. With reduced motion the dot stops and the state text remains. Focus states are visible, the contrast passes, and the keyboard order follows the page.

## 9. The 27 fixes

All 27 established fixes apply. The multi-token adaptations:

- Fix 1: the entry state is the token list, not an active order.
- Fix 3: the status is "Monitoring WIF", with the token named, and the live pulse.
- Fix 8: the line is "When WIF hits the sell price", with the token named.
- Fix 11: all five labels follow the no-test-prefix rule.
- Fix 15: "Multi-token is deferred" is superseded by the owner's later direction. The rest of the fix stands: the current WIF flow is still the first end-to-end test.
- Fix 19: the advanced settings stay dropped. The screen shows the amount and the four rules.
- Fix 26: the two-reading help line stays exactly as approved.
- Fix 27: the test trigger stays in Devnet tools.

## 10. The checks

- The stranger test on the no-wallet and monitoring views: what is this, what is it doing now, what do I press first.
- The 27 fixes checked one by one in the preview, then in the app.
- The browser at 390, 1112 and 1440 with no console errors and no horizontal overflow.
- The real data in the receipt, and a labeled example only where the state is not real.
- The screenshots in `docs/screens`.
- The copy scan for the banned words before the build is called done.

## 11. What this plan does not decide

The product name. The UI uses a neutral mark and no name until the owner chooses one. The page title and the header do not invent a name.