# UI

**Status: design draft. No UI code yet.**

## The first screen

"Protect a Solana memecoin from a crash or a liquidity drain. You keep the token. The app can only sell it to USDC if your rule fires."

## Pages

1. **Home**: the position, the status, the rule, the pools, the last action.
2. **Protect**: the token check, the amount, the delegate, the rule, the confirm.
3. **Activity**: the triggers, the exits, the receipts.
4. **Mandate**: the details, the revoke, the support and risk disclosure.

### Home

- The position card: token, amount, current value, trail high, drawdown.
- The status: watching, triggered, exiting, exited, failed, revoked.
- The rule: 20 percent trailing, 30 percent liquidity, 5 percent slippage.
- The pools: the two qualifying depths and the last check time.
- The envelope: inside or outside, and the maximum position.
- The last action: time, type, result.
- The primary action: "Protect a position" if none; "View mandate" if active.

### Protect

1. **Token check.** Select WIF. The app checks the mint, the pools, the depth, the freeze authority and the token program. If outside the envelope, it refuses and gives the reasons.
2. **Amount.** Show the maximum position at the current depth. The user enters the amount. Show the estimated exit value and the slippage cap.
3. **Delegate.** "You keep the token. You approve the program to move up to X WIF only for the swap. You can revoke anytime." The wallet shows the approval.
4. **Rule.** Default 20 percent trailing, 30 percent liquidity, 5 percent slippage. The user can change them.
5. **Confirm.** Show the mandate summary, the expiry, the fee (deferred), and the devnet status once.

The success state: "Watching. The keeper checks every 30 seconds."

### Activity

- A list of triggers and exits: time, reason, price, depth, amount in, amount out, slippage, transaction signature, result.
- The receipt detail: the full evidence.
- The empty state: "No triggers yet. The app is watching."
- The failure state: "Exit failed: the route had no liquidity. Retry scheduled."

### Mandate

- The details: owner, token, amount, destination, rule, expiry, status, created.
- The revoke button: "Revoke protection." A confirmation. After revoke, the status is Revoked and the program can no longer move the token.
- The support link and the risk disclosure.
- The devnet status once.

## States

- No wallet.
- Wrong network.
- Checking token.
- Outside the envelope, refused.
- Ready.
- Approving the delegate.
- Watching.
- Triggered.
- Exiting.
- Exited.
- Failed.
- Revoked.
- Data stale.
- Keeper offline.

## Copy rules

- One-line product, plain words.
- No "demo" on every screen. One devnet status in the footer and the README.
- Specific limits at the point of decision.
- The refusal explains why.
- The attribution "Data by Coingecko API" in the data footer on every data screen.
- The risk disclosure: "This is a rule-based exit, not insurance. The exit can fail."

## Visual

- Reuse the M4 Manrope and IBM Plex Mono system unless the owner changes it.
- The chrome can be glass; the evidence deck stays solid.
- Mobile at 390: stack, 44 pixel touch targets, no sideways scroll.
- Accessibility: visible focus, keyboard, status by word and color, AA contrast.

## Data

- Every price and depth shows its fetch time.
- The signal, the quote and the test fill are labeled separately.
- The receipt links to the transaction.

## Open

- The name, D3.
- The visual direction, reuse or new.
- The fee display.