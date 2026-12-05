export type TriggerReason = "trailing_stop" | "liquidity_drop" | "none";

export interface Rule {
  trailingStopPercent: number;
  liquidityDropPercent: number;
  liquidityWindowMinutes: number;
  confirmationChecks: number;
  confirmationIntervalSeconds: number;
}

export interface Envelope {
  token: string;
  mint: string;
  decimals: number;
  qualifyingPools: string[];
  minPoolDepthUsd: number;
  maxPositionPctOfSmallestPool: number;
  slippageCapPercent: number;
  rule: Rule;
}

export interface PoolSnapshot {
  address: string;
  name: string;
  reserveUsd: number;
  priceUsd: number;
  fetchedAt: string;
}

export interface MarketSnapshot {
  tokenMint: string;
  priceUsd: number;
  executablePriceUsd: number;
  pools: PoolSnapshot[];
  fetchedAt: string;
}

export interface TriggerSample {
  at: string;
  priceUsd: number;
  executablePriceUsd: number;
  aggregateDepthUsd: number;
}

export interface TriggerState {
  trailingHighUsd: number;
  samples: TriggerSample[];
  stopConfirmations: number;
  liquidityConfirmations: number;
}

export interface TriggerDecision {
  fire: boolean;
  reasons: TriggerReason[];
  priceUsd: number;
  executablePriceUsd: number;
  trailingHighUsd: number;
  drawdownPercent: number;
  aggregateDepthUsd: number;
  depthDropPercent: number;
  liquidityPoolsSeen: number;
  stopConfirmations: number;
  liquidityConfirmations: number;
  firedAt: string | null;
}

export interface TriggerResult {
  decision: TriggerDecision;
  state: TriggerState;
}

export interface OhlcvPoint {
  at: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DrawdownEvent {
  peakAt: string;
  peakPrice: number;
  troughAt: string;
  troughPrice: number;
  drawdownPercent: number;
}