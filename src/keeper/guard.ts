export interface GuardWatch {
  high: number;
  depthHigh: number;
  confirmations: number;
  lastSampleAt: string | null;
}

export interface GuardSample {
  priceUsd: number;
  depthUsd: number;
  fetchedAt: string;
}

export interface GuardRules {
  stopPercent: number;
  liquidityPercent: number;
}

export interface ObserveResult {
  watch: GuardWatch;
  fire: boolean;
  drawdown: number;
  depthDrop: number;
}

export function observe(
  watch: GuardWatch | null,
  sample: GuardSample,
  rules: GuardRules,
): ObserveResult {
  if (watch === null) {
    return {
      watch: {
        high: sample.priceUsd,
        depthHigh: sample.depthUsd,
        confirmations: 0,
        lastSampleAt: sample.fetchedAt,
      },
      fire: false,
      drawdown: 0,
      depthDrop: 0,
    };
  }

  const drawdown =
    watch.high > 0
      ? Math.max(0, ((watch.high - sample.priceUsd) / watch.high) * 100)
      : 0;
  const depthDrop =
    watch.depthHigh > 0
      ? Math.max(0, ((watch.depthHigh - sample.depthUsd) / watch.depthHigh) * 100)
      : 0;

  if (watch.lastSampleAt === sample.fetchedAt) {
    return { watch, fire: false, drawdown, depthDrop };
  }

  const high = Math.max(watch.high, sample.priceUsd);
  const depthHigh = Math.max(watch.depthHigh, sample.depthUsd);
  const currentDrawdown =
    high > 0 ? Math.max(0, ((high - sample.priceUsd) / high) * 100) : 0;
  const currentDepthDrop =
    depthHigh > 0 ? Math.max(0, ((depthHigh - sample.depthUsd) / depthHigh) * 100) : 0;

  const breach =
    currentDrawdown + 1e-9 >= rules.stopPercent ||
    currentDepthDrop + 1e-9 >= rules.liquidityPercent;
  const confirmations = breach ? watch.confirmations + 1 : 0;

  return {
    watch: { high, depthHigh, confirmations, lastSampleAt: sample.fetchedAt },
    fire: confirmations >= 2,
    drawdown: currentDrawdown,
    depthDrop: currentDepthDrop,
  };
}