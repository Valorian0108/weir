import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEMO_PATH = join(process.cwd(), "data", "guard-demo.json");
const MAX_POINTS = 240;
const ARM_DELAY_MS = 20_000;

export const DEMO_START_PRICE = 1;
export const DEMO_DROP_PRICE = 0.8;
export const DEMO_DEPTH_USD = 1_500;

export type DemoPhase = "idle" | "armed" | "dropped";

export interface DemoPoint {
  at: string;
  price: number;
}

export interface DemoState {
  priceUsd: number;
  highUsd: number;
  depthUsd: number;
  phase: DemoPhase;
  updatedAt: string;
  points: DemoPoint[];
}

function initial(now = new Date()): DemoState {
  const points: DemoPoint[] = [];
  for (let index = 11; index >= 0; index -= 1) {
    points.push({
      at: new Date(now.getTime() - index * 300_000).toISOString(),
      price: DEMO_START_PRICE,
    });
  }
  return {
    priceUsd: DEMO_START_PRICE,
    highUsd: DEMO_START_PRICE,
    depthUsd: DEMO_DEPTH_USD,
    phase: "idle",
    updatedAt: now.toISOString(),
    points,
  };
}

function write(state: DemoState): DemoState {
  const value: DemoState = {
    ...state,
    points: state.points.slice(-MAX_POINTS),
  };
  writeFileSync(DEMO_PATH, `${JSON.stringify(value, null, 2)}\n`);
  return value;
}

export function readDemo(): DemoState {
  if (!existsSync(DEMO_PATH)) {
    return initial();
  }
  try {
    const parsed = JSON.parse(readFileSync(DEMO_PATH, "utf8")) as Partial<DemoState>;
    const fallback = initial();
    return {
      priceUsd:
        typeof parsed.priceUsd === "number" && parsed.priceUsd > 0
          ? parsed.priceUsd
          : fallback.priceUsd,
      highUsd:
        typeof parsed.highUsd === "number" && parsed.highUsd > 0
          ? parsed.highUsd
          : fallback.highUsd,
      depthUsd:
        typeof parsed.depthUsd === "number" && parsed.depthUsd > 0
          ? parsed.depthUsd
          : fallback.depthUsd,
      phase:
        parsed.phase === "armed" || parsed.phase === "dropped" ? parsed.phase : "idle",
      updatedAt:
        typeof parsed.updatedAt === "string" ? parsed.updatedAt : fallback.updatedAt,
      points: Array.isArray(parsed.points) && parsed.points.length > 0
        ? parsed.points
        : fallback.points,
    };
  } catch {
    return initial();
  }
}

export function advanceDemo(nowIso: string): DemoState {
  const state = readDemo();
  const point = (price: number): DemoPoint => ({ at: nowIso, price });

  if (state.phase === "idle") {
    return write({
      ...state,
      priceUsd: DEMO_START_PRICE,
      highUsd: DEMO_START_PRICE,
      depthUsd: DEMO_DEPTH_USD,
      phase: "armed",
      updatedAt: nowIso,
      points: [...state.points, point(DEMO_START_PRICE)],
    });
  }

  if (
    state.phase === "armed" &&
    Date.now() - Date.parse(state.updatedAt) >= ARM_DELAY_MS
  ) {
    return write({
      ...state,
      priceUsd: DEMO_DROP_PRICE,
      highUsd: Math.max(state.highUsd, DEMO_DROP_PRICE),
      depthUsd: DEMO_DEPTH_USD,
      phase: "dropped",
      updatedAt: nowIso,
      points: [...state.points, point(DEMO_DROP_PRICE)],
    });
  }

  return write({
    ...state,
    priceUsd: state.priceUsd,
    highUsd: Math.max(state.highUsd, state.priceUsd),
    depthUsd: DEMO_DEPTH_USD,
    updatedAt: nowIso,
    points: [...state.points, point(state.priceUsd)],
  });
}

export function setDemoPrice(priceUsd: number, nowIso: string): DemoState {
  const state = readDemo();
  return write({
    ...state,
    priceUsd,
    highUsd: Math.max(state.highUsd, priceUsd),
    depthUsd: DEMO_DEPTH_USD,
    phase: "dropped",
    updatedAt: nowIso,
    points: [...state.points, { at: nowIso, price: priceUsd }],
  });
}

export function resetDemo(nowIso: string): DemoState {
  const state = readDemo();
  if (state.phase === "idle" && state.priceUsd === DEMO_START_PRICE) {
    return state;
  }
  return write({
    priceUsd: DEMO_START_PRICE,
    highUsd: DEMO_START_PRICE,
    depthUsd: DEMO_DEPTH_USD,
    phase: "idle",
    updatedAt: nowIso,
    points: [...state.points, { at: nowIso, price: DEMO_START_PRICE }],
  });
}