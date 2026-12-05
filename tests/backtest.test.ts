import test from "node:test";
import assert from "node:assert/strict";
import { findDrawdowns, replayPriceStop } from "../src/backtest/replay.ts";
import { WIF_ENVELOPE } from "../src/domain/envelope.ts";
import type { OhlcvPoint } from "../src/domain/types.ts";

function point(at: string, close: number): OhlcvPoint {
  return { at, open: close, high: close, low: close, close, volume: 100 };
}

test("replay fires on a 20 percent trailing stop after two closes", () => {
  const points = [
    point("2026-12-01T00:00:00.000Z", 1),
    point("2026-12-01T01:00:00.000Z", 1.1),
    point("2026-12-01T02:00:00.000Z", 0.85),
    point("2026-12-01T03:00:00.000Z", 0.85),
  ];
  const result = replayPriceStop(points, WIF_ENVELOPE);
  assert.equal(result.decision.fire, true);
  assert.equal(result.index, 3);
  assert.equal(result.point?.close, 0.85);
  assert.deepEqual(result.decision.reasons, ["trailing_stop"]);
});

test("replay does not fire when the drop stays above the stop", () => {
  const points = [
    point("2026-12-01T00:00:00.000Z", 1),
    point("2026-12-01T01:00:00.000Z", 0.9),
    point("2026-12-01T02:00:00.000Z", 0.85),
  ];
  const result = replayPriceStop(points, WIF_ENVELOPE);
  assert.equal(result.decision.fire, false);
  assert.equal(result.point, null);
});

test("findDrawdowns finds the deepest local peak to trough", () => {
  const points = [
    point("2026-11-01T00:00:00.000Z", 1),
    point("2026-11-02T00:00:00.000Z", 1.2),
    point("2026-11-03T00:00:00.000Z", 0.6),
    point("2026-11-04T00:00:00.000Z", 0.9),
  ];
  const events = findDrawdowns(points, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].peakPrice, 1.2);
  assert.equal(events[0].troughPrice, 0.6);
  assert.ok(Math.abs(events[0].drawdownPercent - 50) < 1e-9);
});

test("findDrawdowns spaces events by at least 30 days", () => {
  const points = [
    point("2026-01-01T00:00:00.000Z", 1),
    point("2026-01-02T00:00:00.000Z", 1.2),
    point("2026-01-03T00:00:00.000Z", 0.6),
    point("2026-01-04T00:00:00.000Z", 1.1),
    point("2026-01-05T00:00:00.000Z", 0.7),
    point("2026-02-20T00:00:00.000Z", 1.3),
    point("2026-02-21T00:00:00.000Z", 0.8),
  ];
  const events = findDrawdowns(points, 3);
  assert.equal(events.length, 2);
  assert.ok(events.some((event) => event.troughAt.startsWith("2026-02-21")));
});

test("findDrawdowns refuses an empty input without throwing", () => {
  assert.deepEqual(findDrawdowns([], 3), []);
});

test("replay refuses an empty input", () => {
  assert.throws(() => replayPriceStop([], WIF_ENVELOPE), /must not be empty/);
});