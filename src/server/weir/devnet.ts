import { PublicKey } from "@solana/web3.js";

import { loadKeypair } from "../../cli/env.ts";
import { WeirClient } from "../../weir-chain/client.ts";
import { loadWeirDevnetFile } from "../../weir-chain/devnet.ts";
import { mandatePda } from "../../weir-chain/pdas.ts";
import { assertDevnet, connection } from "../config.ts";
import { resetDemo, setDemoPrice } from "../guard/demo.ts";
import { getMarketFor } from "../guard/market.ts";
import { clearManualPrice, setManualPrice } from "./manual.ts";

export type DevnetPriceAction = "drop" | "reset";

export interface DevnetPriceResult {
  ok: boolean;
  token: string;
  action: DevnetPriceAction;
  priceUsd: string;
  signature: string;
}

export async function moveDevnetPrice(
  wallet: string,
  symbol: string,
  action: DevnetPriceAction,
): Promise<DevnetPriceResult> {
  assertDevnet();
  const file = loadWeirDevnetFile();
  const token = file.tokens.find((entry) => entry.symbol === symbol);
  if (token === undefined) {
    throw new Error(`unknown token ${symbol}`);
  }
  const conn = connection();
  const keeper = loadKeypair();
  const client = new WeirClient(conn, keeper);
  const mint = new PublicKey(token.mint);
  const tokenConfig = await client.fetchTokenConfig(mint);
  if (tokenConfig.primary !== "scripted") {
    throw new Error("the manual price is only available on the scripted devnet source");
  }
  const owner = new PublicKey(wallet);
  const mandate = await client.fetchMandate(owner, mint).catch(() => null);
  const now = new Date().toISOString();
  let priceUsd: bigint;

  if (action === "drop") {
    if (mandate === null || mandate.status !== "active") {
      throw new Error("set an active order first, then simulate the drop");
    }
    priceUsd = mandate.sellPriceUsd;
    if (priceUsd <= 0n) {
      throw new Error("the order has no sell price yet");
    }
    setManualPrice(token.mint, priceUsd);
    if (token.demo === true) {
      setDemoPrice(Number(priceUsd) / 1_000_000_000, now);
    }
  } else {
    clearManualPrice(token.mint);
    if (token.demo === true) {
      resetDemo(now);
    }
    const market = await getMarketFor(token);
    priceUsd = BigInt(Math.round(market.priceUsd * 1_000_000_000));
    if (priceUsd <= 0n) {
      throw new Error("the market price is not available");
    }
  }

  const balance = await conn
    .getTokenAccountBalance(new PublicKey(token.poolUsdc), "confirmed")
    .catch(() => null);
  const poolUsdc = balance === null ? 0n : BigInt(balance.value.amount);
  const depthUsd = poolUsdc * 1_000n;
  const signature = await client.observePriceBatch(
    mint,
    priceUsd,
    depthUsd,
    Math.max(tokenConfig.minSamples, 1),
  );
  if (mandate !== null) {
    await client.syncMandates(mint, [mandatePda(owner, mint)[0]]);
  }

  return {
    ok: true,
    token: symbol,
    action,
    priceUsd: priceUsd.toString(),
    signature,
  };
}