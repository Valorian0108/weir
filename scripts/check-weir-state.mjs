import { readFileSync } from "node:fs";
import { Connection, PublicKey } from "@solana/web3.js";

import { WeirClient } from "../src/weir-chain/client.ts";

const config = JSON.parse(readFileSync("config/weir-devnet.json", "utf8"));
const client = new WeirClient(new Connection(process.env.VAULT_RPC_URL, "confirmed"));
const now = Math.floor(Date.now() / 1000);
for (const token of config.tokens) {
  const mint = new PublicKey(token.mint);
  const tokenConfig = await client.fetchTokenConfig(mint);
  const history = await client.fetchHistory(mint);
  console.log({
    symbol: token.symbol,
    primary: tokenConfig.primary,
    depthFloorUsd: tokenConfig.depthFloorUsd.toString(),
    twapWindow: tokenConfig.twapWindow,
    minSamples: tokenConfig.minSamples,
    maxPriceAge: tokenConfig.maxPriceAge.toString(),
    twapValid: history.twapValid,
    count: history.count,
    seq: history.seq.toString(),
    twapUsd: history.twapUsd.toString(),
    spotUsd: history.spotUsd.toString(),
    depthUsd: history.depthUsd.toString(),
    age: now - Number(history.twapAt),
  });
}