import type { OhlcvPoint, PoolSnapshot } from "../domain/types.ts";

export interface CoinGeckoOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface TokenPools {
  token: {
    name: string;
    symbol: string;
    address: string;
    priceUsd: number;
    totalReserveUsd: number;
  };
  pools: PoolSnapshot[];
}

const DEFAULT_BASE = "https://pro-api.coingecko.com/api/v3";
const DEFAULT_TIMEOUT_MS = 15_000;
const MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function asNumber(value: unknown, field: string): number {
  const parsed =
    typeof value === "string" ? Number(value) : typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(parsed)) {
    throw new Error(`CoinGecko returned an invalid ${field}`);
  }
  return parsed;
}

function asString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`CoinGecko returned an invalid ${field}`);
  }
  return value;
}

export function parseTokenPools(payload: unknown): TokenPools {
  const root = payload as {
    data?: { attributes?: Record<string, unknown> };
    included?: unknown[];
  };
  const attributes = root.data?.attributes;
  if (!attributes) {
    throw new Error("CoinGecko response is missing data.attributes");
  }

  const included = Array.isArray(root.included) ? root.included : [];
  const fetchedAt = new Date().toISOString();
  const pools: PoolSnapshot[] = included
    .filter((item): item is { type: string; attributes: Record<string, unknown> } => {
      if (typeof item !== "object" || item === null) return false;
      const candidate = item as { type?: unknown; attributes?: unknown };
      return candidate.type === "pool" && typeof candidate.attributes === "object";
    })
    .map((item) => ({
      address: asString(item.attributes.address, "pool address"),
      name: asString(item.attributes.name, "pool name"),
      reserveUsd: asNumber(item.attributes.reserve_in_usd, "pool reserve_in_usd"),
      priceUsd: asNumber(item.attributes.base_token_price_usd, "pool base_token_price_usd"),
      fetchedAt,
    }));

  if (pools.length === 0) {
    throw new Error("CoinGecko returned no pools");
  }

  return {
    token: {
      name: asString(attributes.name, "token name"),
      symbol: asString(attributes.symbol, "token symbol"),
      address: asString(attributes.address, "token address"),
      priceUsd: asNumber(attributes.price_usd, "token price_usd"),
      totalReserveUsd: asNumber(attributes.total_reserve_in_usd, "token total_reserve_in_usd"),
    },
    pools,
  };
}

export function parseOhlcv(payload: unknown): OhlcvPoint[] {
  const root = payload as {
    data?: { attributes?: { ohlcv_list?: unknown } };
  };
  const list = root.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) {
    throw new Error("CoinGecko response is missing ohlcv_list");
  }
  return list.map((row, index) => {
    if (!Array.isArray(row) || row.length < 6) {
      throw new Error(`OHLCV row ${index} is malformed`);
    }
    const values = row.slice(0, 6).map((value) => Number(value));
    if (values.some((value) => !Number.isFinite(value))) {
      throw new Error(`OHLCV row ${index} has a non-numeric value`);
    }
    const [timestamp, open, high, low, close, volume] = values;
    return {
      at: new Date(timestamp * 1000).toISOString(),
      open,
      high,
      low,
      close,
      volume,
    };
  });
}

export class CoinGeckoClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: CoinGeckoOptions) {
    if (!options.apiKey) {
      throw new Error("CoinGecko API key is required");
    }
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private async get(path: string): Promise<unknown> {
    const response = await this.fetchImpl(`${this.baseUrl}/${path}`, {
      headers: {
        accept: "application/json",
        "x-cg-pro-api-key": this.apiKey,
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error(`CoinGecko rejected the key (HTTP ${response.status})`);
      }
      if (response.status === 429) {
        throw new Error("CoinGecko rate limit reached (HTTP 429)");
      }
      throw new Error(`CoinGecko request failed (HTTP ${response.status})`);
    }

    return response.json();
  }

  async getTokenPools(mint: string): Promise<TokenPools> {
    if (!MINT_PATTERN.test(mint)) {
      throw new Error("mint must be a base58 Solana address");
    }
    const payload = await this.get(
      `onchain/networks/solana/tokens/${mint}?include=top_pools`,
    );
    return parseTokenPools(payload);
  }

  async getPoolOhlcv(
    poolAddress: string,
    timeframe: "minute" | "hour" | "day" | "second",
    aggregate: number,
    limit: number,
    beforeTimestamp?: number,
  ): Promise<OhlcvPoint[]> {
    if (!MINT_PATTERN.test(poolAddress)) {
      throw new Error("poolAddress must be a base58 Solana address");
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new Error("limit must be an integer between 1 and 1000");
    }
    const params = new URLSearchParams({
      aggregate: String(aggregate),
      limit: String(limit),
      currency: "usd",
    });
    if (beforeTimestamp !== undefined) {
      if (!Number.isInteger(beforeTimestamp) || beforeTimestamp <= 0) {
        throw new Error("beforeTimestamp must be a positive integer");
      }
      params.set("before_timestamp", String(beforeTimestamp));
    }
    const payload = await this.get(
      `onchain/networks/solana/pools/${poolAddress}/ohlcv/${timeframe}?${params.toString()}`,
    );
    return parseOhlcv(payload);
  }

  async getTokenOhlcv(
    mint: string,
    timeframe: "minute" | "hour" | "day" | "second",
    aggregate: number,
    limit: number,
    beforeTimestamp?: number,
  ): Promise<OhlcvPoint[]> {
    if (!MINT_PATTERN.test(mint)) {
      throw new Error("mint must be a base58 Solana address");
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new Error("limit must be an integer between 1 and 1000");
    }
    const params = new URLSearchParams({
      aggregate: String(aggregate),
      limit: String(limit),
      currency: "usd",
    });
    if (beforeTimestamp !== undefined) {
      if (!Number.isInteger(beforeTimestamp) || beforeTimestamp <= 0) {
        throw new Error("beforeTimestamp must be a positive integer");
      }
      params.set("before_timestamp", String(beforeTimestamp));
    }
    const payload = await this.get(
      `onchain/networks/solana/tokens/${mint}/ohlcv/${timeframe}?${params.toString()}`,
    );
    return parseOhlcv(payload);
  }
}