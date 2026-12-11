import { readFileSync } from "node:fs";
import { Connection, PublicKey } from "@solana/web3.js";

import { WeirClient } from "../src/weir-chain/client.ts";

const config = JSON.parse(readFileSync("config/weir-devnet.json", "utf8"));
const token = config.tokens.find((entry) => entry.symbol === "WIF");
const client = new WeirClient(new Connection(process.env.VAULT_RPC_URL, "confirmed"));
const mint = new PublicKey(token.mint);
const history = await client.fetchHistory(mint);
const tokenConfig = await client.fetchTokenConfig(mint);
console.log({
  twapValid: history.twapValid,
  count: history.count,
  seq: history.seq.toString(),
  twapUsd: history.twapUsd.toString(),
  spotUsd: history.spotUsd.toString(),
  twapAt: history.twapAt.toString(),
  age: Math.floor(Date.now() / 1000) - Number(history.twapAt),
  minSamples: tokenConfig.minSamples,
  maxPriceAge: tokenConfig.maxPriceAge.toString(),
});