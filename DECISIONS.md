# DECISIONS

## Phase 0, 2026-12-05

- V0-01: PHASE 0 APPROVED. Owner's word: "go". The default envelope is accepted: WIF, 20 percent trailing stop, 30 percent liquidity drop, 5 percent of the smallest pool, 5 percent slippage, two checks 30 seconds apart. Devnet only. No real funds.
- V0-02: NON-CUSTODIAL DELEGATE. The user keeps the token. The program's PDA is the SPL token delegate for a specific amount. The program can only swap the approved amount to USDC and send the USDC back to the user. The user can revoke at any time.
- V0-03: MAINNET SIGNAL, DEVNET EXECUTION. The trigger uses real mainnet CoinGecko pool data and a mainnet Jupiter quote. The execution runs on devnet with a test token. The UI shows three numbers: real signal, real quote, test fill.
- V0-04: ATTRIBUTION. "Data by Coingecko API" is a hard hackathon rule. It appears as one quiet line in the data footer on every data screen, not as a banner.
- V0-05: PERFECT, NOT 100 PERCENT. The product is perfect inside the envelope and refuses everything outside it. The refusal is a feature, not a disclaimer.
- V0-06: LOCAL GIT, NO PUSH. The no-commit order is amended for this build: local commits only, no remote, no push. If the owner vetoes, the fallback is dated folder copies.
- V0-07: THE TOOLCHAIN GAP. Solana CLI and Anchor CLI are missing. The build waits for a WSL2 or Docker decision. No vault code before the toolchain is ready.