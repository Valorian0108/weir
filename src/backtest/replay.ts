import { createTriggerState, evaluateTrigger } from "../domain/trigger.ts";
import type {
  DrawdownEvent,
  Envelope,
  MarketSnapshot,
  OhlcvPoint,
  TriggerDecision,
} from "../domain/types.ts";

export interface ReplayResult {
  decision: TriggerDecision;
  point: OhlcvPoint | null;
  index: number;
}

function ascending(points: OhlcvPoint[]): OhlcvPoint[] {
  return [...points].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

function snapshotFrom(point: OhlcvPoint): MarketSnapshot {
  return {
    tokenMint: "replay",
    priceUsd: point.close,
    executablePriceUsd: point.close,
    pools: [],
    fetchedAt: point.at,
  };
}

export function replayPriceStop(input: OhlcvPoint[], envelope: Envelope): ReplayResult {
  if (input.length === 0) {
    throw new Error("points must not be empty");
  }
  const points = ascending(input);
  const first = points[0];
  let state = createTriggerState(snapshotFrom(first), envelope);
  let lastDecision: TriggerDecision = {
    fire: false,
    reasons: ["none"],
    priceUsd: first.close,
    executablePriceUsd: first.close,
    trailingHighUsd: first.close,
    drawdownPercent: 0,
    aggregateDepthUsd: 0,
    depthDropPercent: 0,
    liquidityPoolsSeen: 0,
    stopConfirmations: 0,
    liquidityConfirmations: 0,
    firedAt: null,
  };

  for (let index = 1; index < points.length; index++) {
    const point = points[index];
    const result = evaluateTrigger(state, snapshotFrom(point), envelope);
    state = result.state;
    lastDecision = result.decision;
    if (result.decision.fire) {
      return { decision: result.decision, point, index };
    }
  }

  return { decision: lastDecision, point: null, index: -1 };
}

export function findDrawdowns(
  input: OhlcvPoint[],
  topN: number,
  windowDays = 30,
  minSpacingDays = 30,
): DrawdownEvent[] {
  if (!Number.isInteger(topN) || topN < 1) {
    throw new Error("topN must be a positive integer");
  }
  if (input.length < 2) {
    return [];
  }
  const points = ascending(input);
  const windowMs = windowDays * 24 * 60 * 60 * 1000;
  const candidates: DrawdownEvent[] = [];

  for (let index = 1; index < points.length; index++) {
    const trough = points[index];
    const startMs = Date.parse(trough.at) - windowMs;
    let peak = points[index - 1];

    for (let back = index - 1; back >= 0; back--) {
      const candidate = points[back];
      if (Date.parse(candidate.at) < startMs) break;
      if (candidate.close > peak.close) peak = candidate;
    }

    if (peak.close <= 0) continue;
    const drawdownPercent = ((peak.close - trough.close) / peak.close) * 100;
    if (drawdownPercent <= 0) continue;

    candidates.push({
      peakAt: peak.at,
      peakPrice: peak.close,
      troughAt: trough.at,
      troughPrice: trough.close,
      drawdownPercent,
    });
  }

  candidates.sort((a, b) => b.drawdownPercent - a.drawdownPercent);
  const selected: DrawdownEvent[] = [];
  const minSpacingMs = minSpacingDays * 24 * 60 * 60 * 1000;

  for (const event of candidates) {
    const troughMs = Date.parse(event.troughAt);
    const tooClose = selected.some(
      (chosen) => Math.abs(Date.parse(chosen.troughAt) - troughMs) <= minSpacingMs,
    );
    if (tooClose) continue;
    selected.push(event);
    if (selected.length >= topN) break;
  }

  return selected;
}