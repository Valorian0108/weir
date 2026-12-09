# UI FIXES FROM THE PREVIEW REVIEW

**Status: the established owner feedback after the first preview, 2026-12-07. The proposed fixes are separate and are not applied until the owner approves. No app code has been changed yet. The multi-token work is parked; the WIF end-to-end is the focus.**

## 1. Established fixes

These are the owner's calls. They are not design suggestions.

1. **The first page is the entry state, not an active order.** A new user must not land on "Watching WIF" with a pre-existing order. The page opens on no wallet, then connect; connected with no order, then set; active, then monitoring.
2. **The headline is not a slogan.** "A stop you can revoke" is out. The first page states the job and the action: stop losses on WIF, connect a wallet to set a stop order, you keep the WIF until it sells, you can cancel anytime.
3. **"Monitoring WIF" is the status, with a live pulse.** Not "Watching WIF." The subline is human: "A live monitor checks WIF every 30 seconds."
4. **The head paragraph is out.** "The keeper checks every 30 seconds. Two checks confirm a breach. You can revoke at any time." is too long, too jargon, and does not explain itself. The two-reading rule and the cancel are short help or action copy, not the first line.
5. **The word "keeper" is out of the UI.** The keeper is the watcher, not a record keeper. The log is the record. The replacement word is still proposed.
6. **"Protection" is rejected as the noun.** It sounds like insurance or a guarantee. The replacement noun is still proposed.
7. **The four rule words can stay, but they need their plain meaning.** Stop, liquidity, slippage and expiry are not self-explanatory:
   - Sell if WIF falls this far from its highest price.
   - Sell if WIF's pool loses this much of its depth.
   - The most price loss the sale will accept.
   - The date the order stops watching.
8. **"When it sells" must name WIF.** The line is "When WIF hits the sell price," not a vague "when it sells."
9. **"If the stop fires" is jargon.** The plain line is "When WIF hits the sell price" or "when the rule is met."
10. **Cancel and revoke must say what is revoked.** The user revokes the program's permission to sell the WIF and closes the order. The WIF stays in the wallet. The owner has no issue with the word "revoke" if it says what it revokes.
11. **The token labels are WIF and USDC.** No "test" prefix or suffix. The devnet status, the README and the explorer links are the evidence that this is a test network.
12. **The body paragraph is the wrong style.** The paragraph is Manrope 400, 14px, ink, 22.4px line height. The font is loaded. It is the only 14px black paragraph on the card; the rest is 10px labels, mono values, or muted captions. It reads like a website paragraph and looks generic. The exact replacement is proposed.
13. **The expiry needs explaining.** "Ends 14 Dec 2026" means the order stops watching on that date. After it, the order does not sell automatically. The default is seven days. The user can cancel earlier.
14. **The first-time question is answered.** No wallet: connect. Connected, no order: set a stop order. Active: monitoring. The active state is not the front page.
15. **Multi-token is deferred.** The current build is WIF only. The extra tokens, the token picker and the wallet token list are not in this pass. The WIF end-to-end is the next test.
16. **The WIF end-to-end is the next proof.** The devnet engine uses the test token that stands in for WIF; the signal is real WIF. The real WIF sale is not on devnet. The flow to test is connect, set, monitor, sell, receipt, cancel.
17. **The test network evidence is the header status, the README and the explorer.** The product copy does not repeat "test." One devnet status, once.
18. **The "program" wording is not the main copy.** The user does not need the word "program." The order or the app is enough. The exact replacement is proposed.
19. **The advanced settings section is dropped.** The owner does not want a user-facing "Advanced" row. The user does not set tranches, route or max network fee. The engine runs the defaults: 2 parts, direct to USDC, 0.001 SOL max network fee. The screen shows only the amount and the four rules.
20. **The noun is "stop order."** Chosen by the owner.
21. **The role word is "monitor."** Chosen by the owner.
22. **The action word is "cancel."** Chosen by the owner. The confirm explains the permission.
23. **The body copy is the short muted line plus "How it works."** Approved by the owner.
24. **The addresses go under "Details."** Approved by the owner.
25. **The log card label is "Activity."** Approved by the owner.
26. **The two-reading help line is "It waits for two checks in a row before it sells."** Approved by the owner.
27. **The test sits in "Devnet tools," not the main card.** Approved by the owner.

## 2. Proposed, awaiting the owner

None. All the proposed items are established as of 2026-12-07.

## 3. Deferred

- Extra tokens, the token picker, the wallet token list and the multi-token program and monitor.
- The real WIF execution. Jupiter and mainnet are not built. The devnet order uses the test token as the WIF stand-in.
- The product name. The working word "Protection" is not the product name.

## 4. The WIF end-to-end

The current app at `http://localhost:3000` has the working flow: connect the wallet, get test tokens, set the order, monitor, test the exit, read the receipt, cancel. The current app still carries the old copy and the old labels. The copy rework is separate from the mechanics test.

The devnet engine sells the test token that stands in for WIF. The signal is real WIF. The real WIF sale is not on devnet. The test proves the flow and the chain path, not a real WIF fill.

## 5. The next artifacts

1. The preview rework with the established fixes. The proposed items stay marked until the owner says yes.
2. The WIF end-to-end test on the current app.
3. The UI plan for the app restyle, using the established fixes.
4. The product name and the noun decision, when the owner is ready.