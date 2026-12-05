import type {
  Envelope,
  MarketSnapshot,
  PoolSnapshot,
  TriggerDecision,
  TriggerReason,
  TriggerResult,
  TriggerSample,
  TriggerState,
} from "./types.ts";

export function aggregateDepth(
  pools: PoolSnapshot[],
  qualifyingPools: string[],
): { totalUsd: number; count: number } {
  const qualifying = new Set(qualifyingPools);
  const seen = pools.filter((pool) => qualifying.has(pool.address));
  return {
    totalUsd: seen.reduce((sum, pool) => sum + pool.reserveUsd, 0),
    count: seen.length,
  };
}

const THRESHOLD_EPSILON = 1e-9;

function meetsThreshold(value: number, threshold: number): boolean {
  return value + THRESHOLD_EPSILON >= threshold;
}

function assertPositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive number`);
  }
}

function assertTimestamp(value: string, name: string): void {
  if (!value || Number.isNaN(Date.parse(value))) {
    throw new Error(`${name} must be an ISO timestamp`);
  }
}

function sampleFrom(snapshot: MarketSnapshot, envelope: Envelope): TriggerSample {
  const depth = aggregateDepth(snapshot.pools, envelope.qualifyingPools);
  return {
    at: snapshot.fetchedAt,
    priceUsd: snapshot.priceUsd,
    executablePriceUsd: snapshot.executablePriceUsd,
    aggregateDepthUsd: depth.totalUsd,
  };
}

export function createTriggerState(snapshot: MarketSnapshot, envelope: Envelope): TriggerState {
  assertPositive(snapshot.priceUsd, "priceUsd");
  assertPositive(snapshot.executablePriceUsd, "executablePriceUsd");
  assertTimestamp(snapshot.fetchedAt, "fetchedAt");
  return {
    trailingHighUsd: snapshot.executablePriceUsd,
    samples: [sampleFrom(snapshot, envelope)],
    stopConfirmations: 0,
    liquidityConfirmations: 0,
  };
}

export function evaluateTrigger(
  state: TriggerState,
  snapshot: MarketSnapshot,
  envelope: Envelope,
): TriggerResult {
  assertPositive(snapshot.priceUsd, "priceUsd");
  assertPositive(snapshot.executablePriceUsd, "executablePriceUsd");
  assertTimestamp(snapshot.fetchedAt, "fetchedAt");

  if (state.samples.some((sample) => sample.at === snapshot.fetchedAt)) {
    throw new Error(`duplicate sample timestamp ${snapshot.fetchedAt}`);
  }

  const depth = aggregateDepth(snapshot.pools, envelope.qualifyingPools);
  const sample = sampleFrom(snapshot, envelope);
  const nowMs = Date.parse(snapshot.fetchedAt);
  const windowMs = envelope.rule.liquidityWindowMinutes * 60_000;
  const samples = [...state.samples, sample].filter(
    (item) => Date.parse(item.at) >= nowMs - windowMs,
  );

  const trailingHighUsd = Math.max(state.trailingHighUsd, snapshot.executablePriceUsd);
  const drawdownPercent =
    ((trailingHighUsd - snapshot.executablePriceUsd) / trailingHighUsd) * 100;

  const maxDepthUsd = Math.max(...samples.map((item) => item.aggregateDepthUsd));
  const depthDropPercent =
    maxDepthUsd > 0
      ? Math.max(0, ((maxDepthUsd - depth.totalUsd) / maxDepthUsd) * 100)
      : 0;

  const liquidityGuardReady = depth.count >= envelope.qualifyingPools.length;
  const stopHit = meetsThreshold(drawdownPercent, envelope.rule.trailingStopPercent);
  const liquidityHit =
    liquidityGuardReady && meetsThreshold(depthDropPercent, envelope.rule.liquidityDropPercent);

  const stopConfirmations = stopHit ? state.stopConfirmations + 1 : 0;
  const liquidityConfirmations = liquidityHit ? state.liquidityConfirmations + 1 : 0;

  const stopFire = stopConfirmations >= envelope.rule.confirmationChecks;
  const liquidityFire = liquidityConfirmations >= envelope.rule.confirmationChecks;

  const reasons: TriggerReason[] = [];
  if (stopFire) reasons.push("trailing_stop");
  if (liquidityFire) reasons.push("liquidity_drop");
  const fire = reasons.length > 0;
  if (!fire) reasons.push("none");

  const decision: TriggerDecision = {
    fire,
    reasons,
    priceUsd: snapshot.priceUsd,
    executablePriceUsd: snapshot.executablePriceUsd,
    trailingHighUsd,
    drawdownPercent,
    aggregateDepthUsd: depth.totalUsd,
    depthDropPercent,
    liquidityPoolsSeen: depth.count,
    stopConfirmations,
    liquidityConfirmations,
    firedAt: fire ? snapshot.fetchedAt : null,
  };

  return {
    decision,
    state: {
      trailingHighUsd,
      samples,
      stopConfirmations,
      liquidityConfirmations,
    },
  };
}