# UI COMPONENT AUDIT

**Status: draft for owner review. No UI code. The product name is pending; "Vault" is the working codename only.**

## What this audit is for

The M4 visual language is going to dress a different product. The system can travel. The M4 product's component set cannot travel whole, because it was built for a market brief, a seal, a 4/4 audit and six pages. The product is a one-page stop-loss and liquidity mandate with a delegate, a keeper, an exit receipt and a revoke.

This audit separates the two. It keeps the system, audits every M4 component, drops what does not fit, adapts what does, and lists the components the product needs but M4 never had. No UI code is written from this document. The next artifact is the one-page UI plan.

## The product in one paragraph

The product watches one token the owner has armed, and automatically sells the approved amount to USDC when the price falls too far from its high or the pool depth drops too far. The owner keeps the token and gives the program a limited SPL delegate. The keeper watches the signal and calls the program after two confirmations. The program can only move the approved amount, only to the pool, and only send USDC to the owner. The owner can revoke. The envelope is the refusal: tokens, positions and pools outside the conditions are not armed. The current build executes on a devnet test asset with a mock 1:1 pool; the WIF signal is real market data; Jupiter and mainnet are not built.

## The M4 visual language in one paragraph

The M4 visual language is Daylight Console (Glass), version 1.2.0, in `C:\Users\USER\m4-agent\DESIGN.md`. The law is: glass is chrome, solid is content. The field is a continuous pale daylight field with soft cobalt, cyan and mint light. The evidence deck is near-solid white. Glass is used only on floating chrome: the topbar, the status and grade capsules, the command dock, the palette and the evidence drawer. Manrope is the interface face. IBM Plex Mono is the evidence face. Cobalt is the one action colour. The seal is the one illustrated object.

The owner's process produced it. The Register paper document and the serif cover were rejected. The references were Raycast for the command surface, The Browser Company for restraint, Prolibu for the spatial field and Intencv for the verdict card, with the constraint "i dont want too dark." The component sheet was approved after removing the serif and the poetic copy. The glass study held three faces against the same structure, and the owner picked B, Manrope. The glass research then fixed the material rule. Impeccable ran the critique and caught the production glass bug. Hallmark and Jury were queued but M4 was parked before them.

## 1. The system layer: keep

These are portable and should not be re-litigated unless the owner says so.

- **Field.** `#F9FCFF` to `#EAF4FC` to `#EAFAF6`, with soft cobalt, cyan and mint light. One continuous light environment. No flat blue band and no single-colour header.
- **Glass.** 52% white fill, 24px blur, 1.45 saturation, a 1px `rgba(255,255,255,0.74)` border, an inner top highlight and a soft blue shadow. Chrome only. Never under text.
- **Deck.** 94% white, 1px white border, soft blue shadow, 24px radius. The evidence lives here. No blur under the text.
- **Type.** Manrope for every UI role, IBM Plex Mono only for hashes, values, ids, timestamps and receipts. Page title 26/1.1/600. Deck title 22/1.2/600. Panel title 18/1.2/600. Body 14/1.65/400. Caption 11/1.55/400. Label 10/1.4/600. Evidence 11/1.6 mono. No serif, no display 800, no mono labels.
- **Colour.** Ink `#102235`, muted `#5A6D80`, cobalt `#1F5EFF`, cyan `#2EC5D3`, mint `#8FE3C0`, pass `#1E7A4D`, fail `#C9362B`, warn `#8A5A1F`.
- **Shape and space.** Spacing 4, 8, 12, 16, 24, 32, 48, 64. Radii: 999px capsules, 24px decks, 10px controls, 16px inner sheets.
- **Motion.** Live dot 4s, sheet slide 180ms, audit stamp 140ms, command palette 160ms, easing `cubic-bezier(.2,.8,.2,1)`. One material idea. No blur animation on large areas. Reduced motion removes the motion but keeps the end state.
- **Accessibility.** Text lives on the deck or on a solid inner sheet, never directly on glass over a moving field. 2px cobalt focus ring, 2px offset, on every control. Status always carries a word and a mark. Solid fallback when transparency is unavailable or reduced. Contrast measured against the worst-case field and the deck: body 4.5:1, large text 3:1.
- **The honesty rules.** Every data-owned time says what it is: signal sample, keeper last check, proof time, event time. Simulated and rehearsal actions are labelled. A prototype that looks live must not lie. The M4 lesson is the fake "last check 2s" capsule; the fix is "last proof 14:43 UTC."
- **The identity rule.** Evidence as aesthetic. The receipt is the visual identity, not a score. The seal is the one illustrated object in M4. In the product, the exit receipt is the proof.

## 2. The M4 components: keep, adapt, drop, replace

| M4 component | M4 role | Product role | Fate |
| --- | --- | --- | --- |
| Status capsule | Floating glass; live dot, source health, last proof | Page status, keeper online, last check, signal sample | Keep, change the data |
| Grade capsule | Floating glass; 4/4 PASS | No equivalent. The envelope is not a grade | Drop |
| Content deck | Brief, audit and receipts on a near-solid deck | Mandate, signal and receipt | Keep |
| Audit rows | Four checks, pass chips, 8% dividers | Receipt rows, keeper log rows, source rows | Adapt |
| Command dock | Glass navigation surface | The action set: arm, test, revoke | Adapt, not a dock |
| Evidence drawer | Glass frame, solid sheet; seal, receipt facts, raw JSON | Receipt and source details | Keep, change the content |
| Seal | Custom SVG, five states, the one illustrated object | No seal. The receipt is the identity | Drop or replace with a proof mark |
| Buttons | 30 to 36px, 10px radius, Manrope 600, cobalt primary | Arm primary, test secondary, revoke fail, faucet secondary, wallet secondary | Keep |
| Toast, tooltip, empty, loading, error | Same roles | Same roles | Keep |
| Command palette | Navigation | None. One page | Drop |
| Record rail and table | Brief history | One mandate; the keeper log is the record | Drop or reduce to the keeper log |
| Brief page | Sealed reading page | None. The receipt is the reading page | Drop |
| Tamper page | Tamper lab | None | Drop |
| Machine page | Source and machine status | The keeper card covers it | Drop |
| Constitution page | The agent's law | None. The risk disclosure is a footer or a small sheet | Drop |
| Page modes 30, 40, 25, 55, 12 | Glass proportion per page | One page only | Keep Home 65 only |
| Run pipeline | Four-stage diagram | None | Drop |
| Audit ring | 4/4 ring | None | Drop |
| Hash chain | Seal chain | The transaction is the proof | Drop |
| Source readout | Source health and calls | The WIF signal source and the receipt source | Adapt |
| Seal breathe | 5s motion | None | Drop |
| Last proof | Honest timestamp | Signal sample and keeper last check | Adapt |
| Simulated label | Labels the rehearsal | Labels the rehearsal and the mock pool | Keep |
| Red halt edge | Failure state | Failure and partial exit state | Adapt |
| "4/4 PASS" language | Grade | None | Drop |

## 3. The product's own components

These do not exist in M4 and are designed from the system, not copied from it.

- **Page head.** The product's status line, one sentence of plain copy, and the page status capsule. The M4 page title and the status capsule, not a marketing hero.
- **Mandate deck.** The amount in IBM Plex Mono. The rule in four labelled values: stop, liquidity, slippage, expiry. The delegate and the mandate address in mono. The status tag. The exit plan summary. The actions.
- **Arm form.** The amount, stop, liquidity, slippage and expiry fields, plus the exit plan fields under A: 1, 2 or 4 tranches, direct or SOL-first, maximum slippage and maximum priority fee. Manrope labels, mono values, solid inputs, a text Max link, and one cobalt primary action.
- **Signal deck.** The WIF price, the 24h high, the drawdown, the pool depth, the 15-minute depth drop, the envelope result, the maximum position, a real-data sparkline, the source and the sample time, and the Coingecko attribution.
- **Keeper deck.** The online state, the last check, and the log rows. The log is the adapted audit row: mono time, a level dot, a plain message.
- **Receipt deck.** The sold amount, the received USDC, the minimum out, the slot, the event time, the status, the balances, the transaction and the mandate links. Under A it adds the route, each fill, the average price, the fees and the remainder.
- **Failure and partial deck.** A solid deck with the red edge, the reason, the amount sold, the amount still held, and the next action. The M4 halt pattern adapted.
- **Envelope refusal.** The reasons at the point of decision, in plain words, with the source of each refusal.
- **Read-only view.** The same decks with the actions hidden and a worded read-only capsule.
- **Wallet and faucet controls.** The wallet connect is a secondary control, not the cobalt primary. The devnet faucet is a secondary helper with a one-line test asset label.
- **The footer.** The Coingecko attribution, the program link and the devnet statement once. The header carries the one devnet status; the footer does not repeat it.

## 4. The one-page composition

- **Topbar.** A placeholder wordmark, the one devnet capsule, the wallet control. The wordmark is neutral until the product is named. "Vault" is not the product name.
- **Page head.** The status title in Manrope 26/600, one plain sentence, and the status capsule on the opposite edge.
- **Main grid.** The mandate deck on the left, the signal deck on the right. Both solid. The status capsule and the topbar are the glass.
- **Below the grid.** The failure or partial deck when it exists, then the receipt deck, then the keeper deck.
- **The source/receipt drawer.** A glass frame around a solid sheet for the transaction, the source calls and the raw receipt facts. This is the M4 evidence drawer, with the seal removed.
- **Footer.** The attribution and the program link.
- **Mobile.** The grid stacks. The capsule tail collapses to one row. The inputs and the primary action fill the width. The touch targets are 44px. No horizontal page scroll.

## 5. The actions and their visual treatment

| Action | Where | Treatment |
| --- | --- | --- |
| Connect wallet | Topbar | Secondary, near-solid, not cobalt |
| Disconnect | Wallet menu | The wallet adapter's menu |
| Get test VLT | Empty mandate deck | Secondary devnet helper, one-line test label |
| Amount, stop, liquidity, slippage, expiry | Arm form | Solid fields, Manrope labels, mono values |
| Tranches, route, priority fee | Arm form under A | Same controls, compact |
| Max | Arm form | Text link, not a button |
| Arm the mandate | Arm form | The one cobalt primary action |
| Test the exit | Active mandate | Secondary, with the rehearsal label |
| Revoke | Active mandate | Fail text, with an inline confirm |
| Retry the exit | Failure or partial | Proposed, needs the owner's decision. The keeper retries automatically; a user retry is a new action |
| Transaction, mandate, program | Receipt and footer | Text links, not app actions |

## 6. The material and colour rules for the restyle

- Glass is chrome. The topbar, the page status capsule and the evidence drawer are glass. The mandate, signal, receipt, failure and keeper decks are solid. No glass on text. No glass on every card.
- Cobalt is the action. The arm button, and the retry if it is approved, are cobalt. The wallet, faucet, test and revoke are secondary or fail, not cobalt.
- The status colours are functional. Watching is warn `#8A5A1F`. Exited is pass `#1E7A4D`. Failure, partial and refused are fail `#C9362B`. Revoked and not armed are muted. The page status always carries a word and a dot.
- The signal sparkline is real data. The M4 "no fake charts" rule does not ban a real data line. It bans decorative charts. The line is one colour, with the stop threshold marked. No other chart.
- The receipt is the identity. No seal is forced. If the owner wants a mark, it is a new proof mark, not the M4 seal.
- The type floor is 10px labels and 11px evidence. Do not go below it. The M4 critique found 48 nine-pixel nodes below the floor.
- The glass must ship with both `backdrop-filter` and `-webkit-backdrop-filter`, plus the solid fallback. The M4 production build kept only the WebKit property, and Chromium computed no blur. The product must not repeat that bug.
- The attribution "Data by Coingecko API" sits on the signal and receipt data. The one devnet status is in the header. The test asset boundary is one line at the decision. The rehearsal is labelled where it happens. No repeated demo stamps.

## 7. What the M4 build taught the restyle

- The glass bug: test the built CSS in Chromium, not only the source. Both properties and the fallback.
- The type floor: 10px labels, 11px evidence. Check the built page.
- The deck collapse: 488px because auto margins stopped the grid item stretching. Use width 100% and test at 1000, 1440 and 390.
- The mobile head: stack the title and the meta, collapse the capsule tail, keep the source words.
- The seal at 37px: irrelevant if the seal is dropped. If a proof mark is used, simplify it at small sizes.
- The raw pre dump: structure the receipt and the source sheet. Do not dump JSON as the reading page.
- The fake live check: the product's sample time and keeper last check must be real and labelled.
- The Impeccable critique: run the design skills on the built page, not only on the plan. The M4 score was 23/40 with 50 findings, and the glass bug was in the built CSS. The product should enter the same review queue after the first built page.

## 8. Open decisions for the owner

1. **The name.** The product is unnamed. "Vault" is the working codename. The UI plan will use a neutral placeholder until the owner names it.
2. **One screen.** The current direction is one screen. The owner's ideas may add or remove sections. This audit assumes one screen, not four pages.
3. **The receipt.** A solid receipt deck on the page plus a source drawer, or a drawer only. The audit recommends the deck plus the drawer.
4. **The seal.** Drop the M4 seal, or design a new proof mark. The audit recommends dropping it and letting the receipt be the identity.
5. **The retry.** The keeper retries automatically. Does the user also get a "Retry the exit" action when the keeper stops? The audit marks it as proposed.
6. **The status colours.** Watching amber, exited green, failure red, revoked gray, cobalt only for actions. Confirm or change.
7. **The test asset label.** "Test VLT," "TEST," or another label. The WIF signal is real; the execution asset is a devnet test. The label must not be confused with the product name.
8. **The glass extent.** Topbar, page status capsule and evidence drawer only. The decks and the buttons stay solid. Confirm.
9. **The arm button height.** The M4 law is 30 to 36px. The one-page primary action may need 40 to 44px. The audit recommends 40 on desktop and 44 on mobile.
10. **The sparkline.** A real-data line in cobalt or ink, with the stop threshold in warn or fail. Confirm the colour.

## 9. What comes next

1. The owner answers the ten decisions, or corrects the audit.
2. The one-page UI plan is written in Daylight Console, with the product's own components and the actions.
3. The owner approves the UI plan and the Phase 3 engineering plan.
4. The approval log records the visual direction, the component audit and the UI plan.
5. The UI is built only after those approvals. The Phase 3 engineering work, starting with the swap verification, runs in parallel.

The product name is not decided here. The wordmark is a placeholder until the owner names the product.