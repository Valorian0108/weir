# CHARTER

## The user

The owner. A memecoin holder who watched a wallet fall from over 1,000,000 naira to 150,000 naira.

## The promise

The app watches a supported token's price and pool depth. When a trailing stop or a liquidity guard fires, it attempts to sell the approved amount to USDC, inside the envelope. It will not save every token, and it will not claim 100 percent.

## The envelope

WIF, 20 percent trailing stop, 30 percent liquidity drop, 5 percent of the smallest pool, 5 percent slippage, two checks 30 seconds apart. The full table is in `docs/ENVELOPE.md`.

## The refusal

If the token, the position, or the pool is outside the envelope, the app refuses and says why. The refusal is part of the product.

## The trust model

The user keeps the token. The user approves the program's PDA as an SPL token delegate for a specific amount. The program can only swap that token to USDC and send the USDC back to the user. The user can revoke at any time. The keeper can trigger an exit but cannot redirect funds, exceed the amount, or exceed the slippage cap.

## The fee

Deferred for the hackathon.

## The legal position

Non-custodial software. No guarantee of execution. No investment advice. Devnet only for the hackathon. A mainnet pilot requires a review, a multisig, and a legal review.

## What it is not

Not a guarantee. Not a trading bot. Not a portfolio tracker. Not a custodial service.

## The first screen

"Protect a Solana memecoin from a crash or a liquidity drain. You keep the token. The app can only sell it to USDC if your rule fires."