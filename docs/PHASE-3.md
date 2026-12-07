# PHASE 3

**Status: the app is built and proven against the devnet program. The wallet connect is wired; the same prepared transactions were signed by test keys and landed on devnet. No mainnet.**

## What is built

- A Next.js 16 app in `app/`, one screen: the mandate, the WIF signal, the keeper and the receipt.
- `POST /api/mandate/prepare`: builds the SPL approve and the `create_mandate` instruction, unsigned, for the user's wallet.
- `POST /api/mandate/revoke`: builds the program revoke and the SPL delegate revoke, unsigned.
- `POST /api/faucet`: sends 0.05 SOL and mints up to 5,000 test VLT to the connected devnet wallet.
- `POST /api/rehearse`: runs the keeper on a scripted drop and executes the real devnet exit.
- `GET /api/state`: reads the config, the wallet's token accounts, the mandate, the keeper log and the live signal.
- `src/cli/keeper.ts`: polls the collector's depth sample every 30 seconds, evaluates the real WIF signal and executes with the server's keeper key.
- `?wallet=<pubkey>`: a read-only view of a mandate, with no actions.
- The app reuses `src/chain` for every account read and instruction; there is no second encoder.

## The design

- A light instrument panel. Cool gray base, ink text, one amber signal color, mono for numbers.
- No serif, no paper cards, no editorial hero copy, not a dark terminal.
- The header carries the one devnet status. The boundary is stated once, at the decision: "Devnet test asset. The signal is real WIF data."
- The first screen answers what this is, what it is doing and what to press first. The signal card is live before a wallet connects.
- The status colors are functional: amber for watching, red for a reached threshold, green for a completed exit.

![First screen](screens/app-first-screen.jpg)

![Active mandate, read-only view](screens/app-active-mandate.jpg)

![Exit receipt](screens/app-exit-receipt.jpg)

## The architecture

- The server prepares an unsigned transaction. The user's Phantom or Solflare wallet signs it. The server never sees the user's key.
- The keeper key stays in `.env` and on the server. It has no custody power; the program enforces the amount, destination, status and expiry.
- The browser never imports the chain runtime. The wallet adapter and the prepared base64 are the client surface; the type bridge is type-only.
- The local JSON store (`data/mandates.json`, `data/keeper.json`) is an index for the app and the keeper. The chain is the source of truth.
- The keeper process is separate from Next. It uses the same `Keeper` loop, trigger and `OnChainExecutor` as the CLI.

## The proof

### A routed arm and a rehearsed exit, wallet A

- Wallet `74Baez9hRGz9TR6BeNcVKb2JjueVevJin4spYed2PUs3`.
- Faucet: 5,000 test VLT and 0.05 SOL.
- Prepare, sign, arm: `hZCrcxT74bbfMwcvV8yugWYv5KNTgot4H37oMBioY7wEPnp5ym27ceHHjXXCnrwyFeAJpbZ7WkS8dPxVBj9ggmu`.
- Mandate `7HhgEZtyUEncnSsFPsViwgMiyJefg8vdvKuUKUANyVuh`, authority `7BmoSjsmo4JVdT6qDfKyEvnf5aphjRSnTs7QT1iUT7T1`, delegate 5,000 VLT.
- The app's `/api/rehearse` ran the keeper on a scripted drop. Exit `nw3iBbDaUHNCZLDfkS2Vtdtm9gWhxu9Y9mPprDABnPJA19rde9eJLYsMLsJmmRoxUgWAri8P5r6G6qgAVX1npUC`, slot 530443662.
- The receipt: 5,000 VLT sold, 5,000 USDC received, minimum 4,750. Balances 5,000 to 0 VLT and 0 to 5,000 USDC. Status exited. Source `rehearsal`.

### The routes, wallet B

- Wallet `45brvsz2qFTX48p2VPtDkTe6CBzJ1f4VGSiKb9DvcjYQ`.
- `/api/faucet`: 5,000 test VLT and 0.05 SOL.
- `/api/mandate/prepare`, signed and sent: `5GKCLZeMFwZ6GbXkJfkVoFe54BGrefVyFpWUDXBH9AUfr8vN6sisVByznkpW8z3YUURCdG5aYdeTxzi4DF71yrvh`. Mandate `BjiU4iH39V1a2Sm8T4ej1ZaWa37eDSiQ6sviWV9MRY16`, delegate active.
- `/api/mandate/revoke`, signed and sent: `5vefUpeQVkyPdCiKr6oF2mde7MBzJqbaxr23sUMYnpesUytU1YsZkR5t3ZDTaLQJuShYK8osZPb4QysKdF86Rfk3`.
- After: status revoked, delegate null, delegated amount 0, token balance 5,000 VLT. The owner kept the token.

### The live signal at the build

- WIF $0.1258, 24h high $0.1331, drawdown 5.5 percent.
- Aggregate depth $3.63M across the two qualifying pools. Envelope OK. Maximum position $4,506.
- The keeper process ran one tick at 11:12:55 and logged "watching" for wallet A. The rehearsal at 11:13:55 was scripted, not a live breach.
- The browser showed the first screen, the active read-only view and the receipt with no console errors.

## What is not proven

- The agent did not click through Phantom or Solflare. The wallet connect is wired and the exact prepared transactions were signed by test keys and landed, but the final connected click is the owner's.
- No live WIF breach has fired the live keeper. The live path is the same loop with the real snapshot; only the scripted snapshots differ in the rehearsal.
- The app executes on the devnet test asset, not WIF. The signal is real WIF data. The screen says so once, at the decision.
- The keeper is a local process. There is no hosting, redundancy or alert channel yet.
- The app's JSON store is a local index. There is no database or indexer.
- The read-only view is public. The actions require the owner wallet.
- No Jupiter, no Token-2022, no mainnet.
- `npm audit --omit=dev` still reports the two web3.js 1.99 advisories recorded in V2-12 (`bigint-buffer` high, `stream-json` moderate). The wallet adapter propagates them; the offered fixes are breaking. Devnet only.

## Next

1. The owner connects Phantom on devnet, uses the faucet, arms a mandate, tests the exit and revokes.
2. Record the pitch: the real WIF signal, the devnet receipt and the revoke.
3. Decide the mainnet and Jupiter path after the hackathon.