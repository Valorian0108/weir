# The hosted keeper

The app and the keeper run as one Railway service. The service has a persistent volume at `/app/data`, a health check at `/api/weir/health`, and a Telegram alert when the keeper stops, a token tick fails, or a sale fails.

## What runs

- `node scripts/start-hosted.mjs` starts the keeper and the Next server.
- The keeper restarts itself after a crash, five seconds later.
- If the Next server exits, the service exits and Railway restarts it.
- The health check returns 200 when the keeper wrote a tick in the last 90 seconds, and 503 otherwise.
- The volume keeps the keeper state, the receipts and the activity across restarts.

## 1. Create the Telegram bot

1. Open Telegram and message `@BotFather`.
2. Send `/newbot`, pick a name, and keep the token it returns.
3. Send the new bot any message.
4. Open `https://api.telegram.org/bot<token>/getUpdates` in a browser and read the `chat.id` value.
5. Keep the token and the chat ID out of the chat and out of git.

The token goes in `TELEGRAM_BOT_TOKEN`. The chat ID goes in `TELEGRAM_CHAT_ID`.

## 2. Create the Railway project

1. Create a Railway account and a new project.
2. Deploy the repository. Either connect the GitHub repo, or run the Railway CLI from this folder:

```
npm i -g @railway/cli
railway login
railway init
railway up
```

3. Add a volume to the service and mount it at `/app/data`.
4. Set the variables in the service:

```
WEIR_APP=1
NODE_ENV=production
VAULT_RPC_URL=<the devnet RPC URL>
COINGECKO_API_KEY=<the CoinGecko key>
VAULT_KEYPAIR_JSON=<the JSON array from .keys/owner.json>
TELEGRAM_BOT_TOKEN=<the bot token>
TELEGRAM_CHAT_ID=<the chat id>
VAULT_FAUCET=1
```

`VAULT_KEYPAIR_JSON` is the whole keyfile content, the JSON array of 64 numbers, on one line. It is a secret. Do not paste it in chat and do not commit it. On the devnet the key is the keeper and the admin, the same key the setup used.

5. The `railway.json` in the repo sets the start command, the health path and the restart policy. The first deploy should show the health check passing and the app at the Railway URL.

## 3. Test it

1. Open the Railway URL. The app should show the six devnet tokens and the keeper online.
2. The Telegram bot should send a "keeper started" message.
3. Set a demo order. The keeper should sell it when the price condition holds.
4. To test the alert, open the service logs and stop the keeper process, or stop the service. The health check goes 503, and the alert is sent for the failed tick or the restart.

## The local test

```
npm run build
PORT=3001 node --env-file=.env scripts/start-hosted.mjs
```

The local `.env` uses `VAULT_KEYPAIR_FILE`. The hosted service uses `VAULT_KEYPAIR_JSON`. Both are supported.

## Mainnet later

The same service runs on mainnet after the audit, the legal memo and the multisig. The changes are:

```
VAULT_RPC_URL=<the mainnet RPC URL>
VAULT_FAUCET=0
VAULT_ALLOW_MAINNET=1
```

The app hides the faucet, the DEMO token and the test exit on mainnet. The keeper key is separate from the multisig upgrade authority. The keeper key stays in the Railway secret and the volume.

## The costs

Railway is about 5 to 20 dollars a month at this size. The Telegram bot is free. The RPC plan depends on the provider; the Helius key already in `.env` reached mainnet in the route test, but the pilot should use a paid plan with a known limit.

## The alert rules

- A keeper start, at most once every 10 minutes.
- A failed token tick, at most once every 5 minutes per token.
- A failed sale, at most once every 10 minutes per order.
- A top-level keeper tick failure, at most once every 5 minutes.
- A successful sale, every time.

If the Telegram variables are missing, the keeper logs the alert instead of sending it. That is the local default.