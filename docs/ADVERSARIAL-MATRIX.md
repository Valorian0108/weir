# The adversarial matrix

The promise is narrow and testable:

> The holder keeps the token. A limited delegate can sell exactly the order amount, only after the on-chain trigger, only into the holder's USDC, only above the floor, and the treasury can take only the 50 bps fee. The admin cannot move the holder's tokens, change the fee, change the treasury or drain the test pool.

This document maps every way to break that promise to a test or an open decision. A case is closed only when the test exists and passes, or when the owner accepts the residual risk in writing.

## The actors

| Actor | Can do | Cannot do |
|---|---|---|
| Holder | Approve the delegate, create the order, revoke, close, call the exit if the trigger is met | Sell someone else's order |
| Keeper | Observe the price, sync the orders, call the exit, choose the route | Move more than the delegate amount, pay anywhere but the bound destination and treasury |
| Admin | Initialize the global config and the token configs | Change the fee, change the treasury, pause, withdraw, move holder funds |
| Upgrade authority | Replace the program | Nothing else on chain, but this is the critical centralization |
| Jupiter route | Swap the tokens | Redirect the output, change the fee, touch another holder account |
| Oracle | Report a price | Force a sale without the two confirmations and the floor |
| Attacker | Front-run, spam, substitute accounts, manipulate a thin pool | Take the holder's tokens without the delegate, the trigger and the floor |

## A. Oracle

| ID | Attack | Expected | Status |
|---|---|---|---|
| A1 | Stale Pyth account | Refuse, fall back to the DEX if configured | Covered by the instruction test and the unit tests |
| A2 | Wrong feed ID | Refuse | Covered by the Pyth unit tests |
| A3 | Wrong Pyth account | Refuse | Covered by the instruction check, unit tests |
| A4 | Confidence too wide | Refuse | Parser code, refusal test gap |
| A5 | Future publish time | Refuse | Parser code, refusal test gap |
| A6 | Pyth and pool divergence | Refuse when the cross-check is on | Function-level pass, refusal gap |
| A7 | Thin pool below the depth floor | Refuse | Gap |
| A8 | Zero or negative price | Refuse | Math unit test, handler gap |
| A9 | Overflow in the price or depth math | Refuse, no wrap | Math unit tests |
| A10 | Wrong pool account or vault order | Refuse | Raydium, Orca and CLMM unit tests |
| A11 | BONK on side B | Correct inverse price | Unit test |
| A12 | Stale fallback and stale primary | Refuse | Covered by the instruction fallback test |

The parser and pool readers are tested against real mainnet bytes. The missing piece is an instruction-level test that runs `observe_price` with the real Pyth and pool accounts in LiteSVM. That is the next oracle test.

## B. Trigger

| ID | Attack | Expected | Status |
|---|---|---|---|
| B1 | One below sample | Refuse | Covered |
| B2 | Two samples inside 30 seconds | Refuse | Covered |
| B3 | Two samples 30 seconds apart | Exit | Covered |
| B4 | Price above the stop | Refuse | Covered by the trigger check, gap for a direct test |
| B5 | Depth above the line | Refuse | Covered |
| B6 | Depth below the line | Exit with the depth trigger | Gap |
| B7 | A pump before the order | The high is higher, the stop is relative | Accepted residual, the depth check is the second guard |
| B8 | A gap over 120 seconds | The history resets and is refused until ten samples | Gap |
| B9 | Duplicate timestamps | No division by zero, the TWAP is stable | Unit test gap |
| B10 | High never falls | The sync only raises the high | Covered |

## C. Delegate

| ID | Attack | Expected | Status |
|---|---|---|---|
| C1 | No delegate | Refuse at create | Covered |
| C2 | Delegate is another key | Refuse at create | Covered by the authority check |
| C3 | Allowance below the order | Refuse at create | Gap |
| C4 | Delegate revoked before the exit | Refuse at exit | Gap |
| C5 | Extra tokens in the holder account | Only the order amount moves | Covered by the exact owner delta, malicious route gap |
| C6 | A second token account of the holder | Refuse, the owner token is bound | Gap |

## D. Exit route

| ID | Attack | Expected | Status |
|---|---|---|---|
| D1 | Wrong destination account | Refuse | Covered |
| D2 | Wrong destination owner or mint | Refuse | Gap |
| D3 | Wrong treasury | Refuse | Gap |
| D4 | Wrong Jupiter program | Refuse | Gap |
| D5 | Route pays the output elsewhere | Refuse, the destination delta is zero | Gap |
| D6 | Route returns below the floor | Refuse | Gap |
| D7 | Route moves more than the order | Refuse, the owner delta is exact | Gap |
| D8 | Route takes the wrong fee | Refuse | Gap |
| D9 | Route pays a fee but not to the treasury | Refuse, the treasury delta is zero | Gap |
| D10 | Route leaves the tokens in an intermediate account | Refuse, the owner delta is exact | Gap |

## E. Fees

| ID | Attack | Expected | Status |
|---|---|---|---|
| E1 | Fee above the cap | Refuse at init | Covered by the fee cap |
| E2 | Fee not 50 bps of the gross | Refuse | Covered by the mock Jupiter test, more route cases gap |
| E3 | Rounding on a tiny gross | The exact floor of the fee, no overcharge | Unit test gap |
| E4 | Fee account substituted | Refuse, the treasury delta | Gap |

## F. Admin and upgrade

| ID | Attack | Expected | Status |
|---|---|---|---|
| F1 | Admin changes the fee | There is no instruction | Open decision, the fee is immutable |
| F2 | Admin changes the treasury | There is no instruction | Open decision, the treasury is immutable |
| F3 | Admin pauses | The `paused` field is never set by any instruction | Open finding |
| F4 | Admin drains the test pool | There is no withdraw instruction | Verified by the instruction set |
| F5 | Non-admin initializes a token | Refuse | Covered |
| F6 | Upgrade authority stolen | The program can be replaced | Critical before mainnet, multisig required |

The `paused` field is checked but unreachable. The kill switch today is stopping the keeper plus the holder revoking. The owner must decide whether to add a pause instruction, likely behind the multisig, or document the keeper stop as the kill switch. This is a program change and a redeploy, so it waits for the decision.

## G. Keeper and operations

| ID | Attack | Expected | Status |
|---|---|---|---|
| G1 | Keeper down | The history goes stale, no exit, the holder can act | Monitoring gap |
| G2 | Keeper stale | Refuse the exit | Covered by the age check |
| G3 | RPC outage | The keeper retries and alerts | Alert gap |
| G4 | Two keepers race | One exit wins, the second sees the exited status | Gap |
| G5 | Keeper restarts | The state reloads, no double sale | Gap |
| G6 | A sale fails | The order stays active | Covered by the revert |

## H. Client and wallet

| ID | Attack | Expected | Status |
|---|---|---|---|
| H1 | The route builder keeps the holder as a signer | Refuse, the builder must not | Covered by the TypeScript route test |
| H2 | The route builder pays a different treasury | Refuse | Covered by the TypeScript route test |
| H3 | The transaction exceeds the packet limit | Refuse or rebuild | Covered by the size test |
| H4 | A fake state API | The wallet shows the real accounts before signing | Open, client review |
| H5 | A malicious RPC | The transaction is built locally and checked by the program | Accepted residual |

## The commands

```
cargo test -p weir
cargo test -p guard
npm test
npm run typecheck
```

The Rust suite runs the program and the mock Jupiter. The two fork tests run the real Jupiter route and the weir CPI on mainnet account state. The TypeScript suite runs the route builder and the encoders.

## Closed in this pass

The following are now covered by tests and pass:

- D5 to D9 and C5: six malicious route tests with the mock Jupiter program. A route that pays the output elsewhere, returns below the floor, moves more than the order, takes the wrong fee, pays the fee elsewhere, or uses the wrong program is refused. The order stays active.
- C3, C4 and C6: a delegate allowance below the order, a delegate revoked before the exit, and a second token account as the source are refused.
- B6: the depth trigger sells when the depth falls below the line.
- B8: a gap over 120 seconds resets the history and the create is refused until ten samples exist.
- G4: a second exit after a success is refused.
- An exit after the expiry is refused, and a wrong mandate ID is refused.

The `weir` suite is 56 tests: 20 library, 33 LiteSVM, the direct Jupiter route, the weir CPI and the real oracle instruction test.

An instruction-level test now runs the real WIF Pyth account, the real WIF/SOL pool and the real SOL/USDC leg through `observe_price`. Two fresh observations make a valid history at the Pyth price, and a stale Pyth falls back to the DEX price.

## Still open

1. **The oracle refusal cases.** The fresh Pyth path and the stale fallback are now instruction-level tests. The confidence, the future timestamp and the cross-check divergence refusals are in the parser and the function; they need direct refusal tests.
2. **The pause decision, F3.** The `paused` field is checked but no instruction can set it. The kill switch today is the keeper stop plus the holder revoke. The owner must decide whether to add a pause instruction, likely behind the multisig, or document the keeper stop as the kill switch. This is a program change and a redeploy.
3. **The client review, H4.** The wallet must show the real accounts and the real destination before signing. The transaction builder is tested, the wallet display is a review item.
4. **The upgrade authority, F6.** The single key is the critical centralization. The multisig is required before mainnet.
5. **The devnet manual price route.** `POST /api/weir/devnet` trusts the `wallet` field without a signature. Anyone who knows an active order can move the shared scripted price and sell every order on that token. The route is devnet only, the source must be scripted, and the mainnet UI hides the buttons, so the residual is test tokens only. A signed nonce is required before this pattern carries any value.
6. **The devnet TWAP window.** The keeper writes ten samples per token in one transaction, so the ring covers about three or four ticks instead of 300 seconds. The manual route flushes forty samples to make a drop move at once. Mainnet needs one observation per token per tick, or a larger ring, so `twap_valid` really means a five minute average.

The rest of the matrix is either covered or an accepted residual with the reason in the table.