import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { CoinGeckoClient } from "../data/coingecko.ts";
import { loadApiKey } from "../data/key.ts";
import { WIF_ENVELOPE, WIF_MINT, checkEnvelope } from "../domain/envelope.ts";
import type { Envelope, MarketSnapshot, PoolSnapshot } from "../domain/types.ts";

const DEPTH_PATH = join(process.cwd(), "data", "depth.jsonl");
const CACHE_MS = 30_000;
const SAMPLE_LIMIT = 120;

interface DepthLine {
  at: string;
  priceUsd: number;
  aggregateDepthUsd: number;
  pools: Array<{
    address: string;
    name: string;
    reserveUsd: number;
    priceUsd: number;
  }>;
}

export interface SignalPool {
  address: string;
  name: string;
  reserveUsd: number;
}

export interface SignalView {
  token: string;
  mint: string;
  priceUsd: number;
  high24h: number;
  drawdownPercent: number;
  depthUsd: number;
  depthDropPercent: number;
  pools: SignalPool[];
  envelopeOk: boolean;
  reasons: string[];
  smallestPoolUsd: number;
  maxPositionUsd: number;
  stopPercent: number;
  liquidityPercent: number;
  stopReached: boolean;
  depthReached: boolean;
  lastSampleAt: string;
  highSource: "coingecko" | "collector";
  degraded: boolean;
  spark: number[];
  attribution: string;
}

let cache: { at: number; value: SignalView } | null = null;
let client: CoinGeckoClient | null = null;

function gecko(): CoinGeckoClient {
  if (client === null) {
    client = new CoinGeckoClient({ apiKey: loadApiKey(), timeoutMs: 8_000 });
  }
  return client;
}

export function readDepthLines(limit = SAMPLE_LIMIT): DepthLine[] {
  if (!existsSync(DEPTH_PATH)) {
    return [];
  }
  const text = readFileSync(DEPTH_PATH, "utf8").trim();
  if (text.length === 0) {
    return [];
  }
  const lines = text.split("\n").slice(-limit);
  const samples: DepthLine[] = [];
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line) as DepthLine;
      if (
        typeof parsed.at === "string" &&
        Number.isFinite(parsed.priceUsd) &&
        parsed.priceUsd > 0 &&
        Number.isFinite(parsed.aggregateDepthUsd) &&
        Array.isArray(parsed.pools)
      ) {
        samples.push(parsed);
      }
    } catch {
      // A torn line at the end of an append is skipped.
    }
  }
  return samples;
}

function poolsFrom(line: DepthLine): PoolSnapshot[] {
  return line.pools.map((pool) => ({
    address: pool.address,
    name: pool.name,
    reserveUsd: pool.reserveUsd,
    priceUsd: pool.priceUsd,
    fetchedAt: line.at,
  }));
}

export function latestSnapshot(): MarketSnapshot | null {
  const samples = readDepthLines(2);
  const latest = samples.at(-1);
  if (!latest) {
    return null;
  }
  return {
    tokenMint: WIF_MINT,
    priceUsd: latest.priceUsd,
    executablePriceUsd: latest.priceUsd,
    pools: poolsFrom(latest),
    fetchedAt: latest.at,
  };
}

export function mandateEnvelope(mandate: {
  stopBps: number;
  liquidityDropBps: number;
  slippageBps: number;
}): Envelope {
  return {
    ...WIF_ENVELOPE,
    rule: {
      ...WIF_ENVELOPE.rule,
      trailingStopPercent: mandate.stopBps / 100,
      liquidityDropPercent: mandate.liquidityDropBps / 100,
    },
    slippageCapPercent: mandate.slippageBps / 100,
  };
}

export async function getSignal(): Promise<SignalView> {
  if (cache !== null && Date.now() - cache.at < CACHE_MS) {
    return cache.value;
  }

  const samples = readDepthLines();
  const latest = samples.at(-1);
  if (!latest) {
    throw new Error("no depth samples; run the collector with npm run collect");
  }

  const pools = poolsFrom(latest);
  const envelope = checkEnvelope(WIF_ENVELOPE, pools);
  const qualifyingAddresses = new Set(WIF_ENVELOPE.qualifyingPools);
  const depthUsd = pools
    .filter((pool) => qualifyingAddresses.has(pool.address))
    .reduce((sum, pool) => sum + pool.reserveUsd, 0);

  const cutoff = Date.parse(latest.at) - WIF_ENVELOPE.rule.liquidityWindowMinutes * 60_000;
  const window = samples.filter((sample) => Date.parse(sample.at) >= cutoff);
  const maxDepth = Math.max(
    latest.aggregateDepthUsd,
    ...window.map((sample) => sample.aggregateDepthUsd),
  );
  const depthDropPercent =
    maxDepth > 0 ? Math.max(0, ((maxDepth - latest.aggregateDepthUsd) / maxDepth) * 100) : 0;

  let high24h = Math.max(...samples.map((sample) => sample.priceUsd));
  let highSource: "coingecko" | "collector" = "collector";
  let degraded = false;
  try {
    const candles = await gecko().getPoolOhlcv(
      WIF_ENVELOPE.qualifyingPools[0],
      "minute",
      5,
      288,
    );
    if (candles.length > 0) {
      high24h = Math.max(...candles.map((candle) => candle.high));
      highSource = "coingecko";
    }
  } catch {
    degraded = true;
  }

  const drawdownPercent =
    high24h > 0 ? Math.max(0, ((high24h - latest.priceUsd) / high24h) * 100) : 0;
  const stopReached =
    drawdownPercent + 1e-9 >= WIF_ENVELOPE.rule.trailingStopPercent;
  const depthReached =
    envelope.ok &&
    depthDropPercent + 1e-9 >= WIF_ENVELOPE.rule.liquidityDropPercent;

  const value: SignalView = {
    token: WIF_ENVELOPE.token,
    mint: WIF_ENVELOPE.mint,
    priceUsd: latest.priceUsd,
    high24h,
    drawdownPercent,
    depthUsd,
    depthDropPercent,
    pools: envelope.qualifyingPools.map((pool) => ({
      address: pool.address,
      name: pool.name,
      reserveUsd: pool.reserveUsd,
    })),
    envelopeOk: envelope.ok,
    reasons: envelope.reasons,
    smallestPoolUsd: envelope.smallestPoolUsd,
    maxPositionUsd: envelope.maxPositionUsd,
    stopPercent: WIF_ENVELOPE.rule.trailingStopPercent,
    liquidityPercent: WIF_ENVELOPE.rule.liquidityDropPercent,
    stopReached,
    depthReached,
    lastSampleAt: latest.at,
    highSource,
    degraded,
    spark: samples.slice(-60).map((sample) => sample.priceUsd),
    attribution: "Data by Coingecko API",
  };
  cache = { at: Date.now(), value };
  return value;
}

export function clearSignalCache(): void {
  cache = null;
}