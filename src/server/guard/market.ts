import { CoinGeckoClient } from "../../data/coingecko.ts";
import { loadApiKey } from "../../data/key.ts";
import type { DevnetToken } from "../../guard-chain/devnet.ts";
import type { OhlcvPoint } from "../../domain/types.ts";
import { readDemo } from "./demo.ts";

const PRICE_CACHE_MS = 60_000;
const HIGH_CACHE_MS = 300_000;

export interface MarketPool {
  address: string;
  name: string;
  reserveUsd: number;
}

export interface MarketView {
  priceUsd: number;
  change24h: number;
  high24h: number;
  drawdownPercent: number;
  depthUsd: number;
  pools: MarketPool[];
  fetchedAt: string;
  degraded: boolean;
}

let client: CoinGeckoClient | null = null;
const priceCache = new Map<string, { at: number; value: MarketView }>();
const highCache = new Map<string, { at: number; value: { high: number; change: number } }>();

function gecko(): CoinGeckoClient {
  if (client === null) {
    client = new CoinGeckoClient({ apiKey: loadApiKey(), timeoutMs: 10_000 });
  }
  return client;
}

function oldestFirst(points: OhlcvPoint[]): OhlcvPoint[] {
  return [...points].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

function recent(points: OhlcvPoint[], ms: number): OhlcvPoint[] {
  const cutoff = Date.now() - ms;
  return points.filter((point) => Date.parse(point.at) >= cutoff);
}

export async function getMarket(
  realMint: string,
  options: { fresh?: boolean } = {},
): Promise<MarketView> {
  const cached = priceCache.get(realMint);
  if (
    options.fresh !== true &&
    cached !== undefined &&
    Date.now() - cached.at < PRICE_CACHE_MS
  ) {
    return cached.value;
  }

  const tokenPools = await gecko().getTokenPools(realMint);
  const priceUsd = tokenPools.token.priceUsd;
  const depthUsd = tokenPools.pools.reduce((sum, pool) => sum + pool.reserveUsd, 0);
  const top = tokenPools.pools[0];

  let high24h = priceUsd;
  let change24h = 0;
  let degraded = false;
  const high = highCache.get(realMint);
  if (high !== undefined && Date.now() - high.at < HIGH_CACHE_MS) {
    high24h = high.value.high;
    change24h = high.value.change;
  } else if (top !== undefined) {
    try {
      const candles = recent(
        oldestFirst(await gecko().getTokenOhlcv(realMint, "minute", 5, 288)),
        24 * 60 * 60 * 1_000,
      );
      if (candles.length > 0) {
        high24h = Math.max(...candles.map((candle) => candle.high));
        const open = candles[0]?.open ?? 0;
        change24h = open > 0 ? ((priceUsd - open) / open) * 100 : 0;
        highCache.set(realMint, { at: Date.now(), value: { high: high24h, change: change24h } });
      }
    } catch {
      degraded = true;
    }
  }

  const value: MarketView = {
    priceUsd,
    change24h,
    high24h,
    drawdownPercent: high24h > 0 ? Math.max(0, ((high24h - priceUsd) / high24h) * 100) : 0,
    depthUsd,
    pools: tokenPools.pools.map((pool) => ({
      address: pool.address,
      name: pool.name,
      reserveUsd: pool.reserveUsd,
    })),
    fetchedAt: new Date().toISOString(),
    degraded,
  };
  priceCache.set(realMint, { at: Date.now(), value });
  return value;
}

export interface ChartPoint {
  at: string;
  close: number;
  high: number;
  low: number;
}

export interface ChartView {
  points: ChartPoint[];
  high: number;
  low: number;
  current: number;
  fetchedAt: string;
}

const chartCache = new Map<string, { at: number; value: ChartView }>();
const CHART_CACHE_MS = 300_000;

export async function getChart(realMint: string, range: "1h" | "24h"): Promise<ChartView> {
  const key = `${realMint}:${range}`;
  const cached = chartCache.get(key);
  if (cached !== undefined && Date.now() - cached.at < CHART_CACHE_MS) {
    return cached.value;
  }
  const market = await getMarket(realMint);
  const candles = oldestFirst(
    await gecko().getTokenOhlcv(
      realMint,
      "minute",
      range === "24h" ? 5 : 1,
      range === "24h" ? 288 : 60,
    ),
  );
  const windowed = recent(candles, range === "24h" ? 24 * 60 * 60 * 1_000 : 60 * 60 * 1_000);
  const chosen = windowed.length > 1 ? windowed : candles.slice(-60);
  const points = chosen.map((candle) => ({
    at: candle.at,
    close: candle.close,
    high: candle.high,
    low: candle.low,
  }));
  const high = points.length > 0 ? Math.max(...points.map((point) => point.high)) : market.priceUsd;
  const low = points.length > 0 ? Math.min(...points.map((point) => point.low)) : market.priceUsd;
  const current = points.at(-1)?.close ?? market.priceUsd;
  const value: ChartView = {
    points,
    high,
    low,
    current,
    fetchedAt: new Date().toISOString(),
  };
  chartCache.set(key, { at: Date.now(), value });
  return value;
}

export type MarketToken = Pick<DevnetToken, "realMint" | "demo">;

function demoMarket(): MarketView {
  const demo = readDemo();
  const first = demo.points[0]?.price ?? demo.priceUsd;
  return {
    priceUsd: demo.priceUsd,
    change24h: first > 0 ? ((demo.priceUsd - first) / first) * 100 : 0,
    high24h: demo.highUsd,
    drawdownPercent:
      demo.highUsd > 0
        ? Math.max(0, ((demo.highUsd - demo.priceUsd) / demo.highUsd) * 100)
        : 0,
    depthUsd: demo.depthUsd,
    pools: [{ address: "demo", name: "Demo pool", reserveUsd: demo.depthUsd }],
    fetchedAt: demo.updatedAt,
    degraded: false,
  };
}

export async function getMarketFor(
  token: MarketToken,
  options: { fresh?: boolean } = {},
): Promise<MarketView> {
  if (token.demo === true) {
    return demoMarket();
  }
  return getMarket(token.realMint, options);
}

export async function getChartFor(
  token: MarketToken,
  range: "1h" | "24h",
): Promise<ChartView> {
  if (token.demo !== true) {
    return getChart(token.realMint, range);
  }
  const demo = readDemo();
  const chosen = demo.points.slice(range === "24h" ? -288 : -60);
  const points = chosen.map((point) => ({
    at: point.at,
    close: point.price,
    high: point.price,
    low: point.price,
  }));
  const values = points.map((point) => point.close);
  const high = Math.max(demo.highUsd, ...values);
  const low = Math.min(...values, demo.priceUsd);
  return {
    points,
    high,
    low,
    current: demo.priceUsd,
    fetchedAt: demo.updatedAt,
  };
}

export function clearMarketCache(): void {
  priceCache.clear();
  highCache.clear();
  chartCache.clear();
}