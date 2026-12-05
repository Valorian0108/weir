import test from "node:test";
import assert from "node:assert/strict";
import { createTriggerState, evaluateTrigger } from "../src/domain/trigger.ts";
import { WIF_ENVELOPE } from "../src/domain/envelope.ts";
import type { MarketSnapshot, PoolSnapshot } from "../src/domain/types.ts";

const [POOL_A, POOL_B] = WIF_ENVELOPE.qualifyingPools;

function pool(address: string, reserveUsd: number, priceUsd = 1): PoolSnapshot {
  return { address, name: address, reserveUsd, priceUsd, fetchedAt: "2026-12-05T00:00:00.000Z" };
}

function snapshot(
  at: string,
  price: number,
  depthA: number,
  depthB: number,
  extra: PoolSnapshot[] = [],
): MarketSnapshot {
  return {
    tokenMint: WIF_ENVELOPE.mint,
    priceUsd: price,
    executablePriceUsd: price,
    pools: [pool(POOL_A, depthA, price), pool(POOL_B, depthB, price), ...extra],
    fetchedAt: at,
  };
}

function stateAtStart(): ReturnType<typeof createTriggerState> {
  return createTriggerState(snapshot("2026-12-05T00:00:00.000Z", 1, 1000, 1000), WIF_ENVELOPE);
}

test("trailing stop needs two confirmations and fires at 20 percent", () => {
  let state = stateAtStart();
  let result = evaluateTrigger(state, snapshot("2026-12-05T00:00:30.000Z", 0.8, 1000, 1000), WIF_ENVELOPE);
  state = result.state;
  assert.equal(result.decision.fire, false, "first 20 percent check must not fire");
  assert.equal(result.decision.stopConfirmations, 1);

  result = evaluateTrigger(state, snapshot("2026-12-05T00:01:00.000Z", 0.8, 1000, 1000), WIF_ENVELOPE);
  assert.equal(result.decision.fire, true);
  assert.deepEqual(result.decision.reasons, ["trailing_stop"]);
  assert.ok(Math.abs(result.decision.drawdownPercent - 20) < 1e-9);
});

test("a 19.9 percent drop does not fire", () => {
  let state = stateAtStart();
  for (let i = 1; i <= 3; i++) {
    const result = evaluateTrigger(
      state,
      snapshot(`2026-12-05T00:0${i}:00.000Z`, 0.801, 1000, 1000),
      WIF_ENVELOPE,
    );
    state = result.state;
    assert.equal(result.decision.fire, false);
    assert.equal(result.decision.stopConfirmations, 0);
  }
});

test("a recovery resets the stop confirmations", () => {
  let state = stateAtStart();
  let result = evaluateTrigger(state, snapshot("2026-12-05T00:00:30.000Z", 0.8, 1000, 1000), WIF_ENVELOPE);
  state = result.state;
  assert.equal(result.decision.stopConfirmations, 1);

  result = evaluateTrigger(state, snapshot("2026-12-05T00:01:00.000Z", 0.9, 1000, 1000), WIF_ENVELOPE);
  state = result.state;
  assert.equal(result.decision.stopConfirmations, 0);
  assert.equal(result.decision.fire, false);

  result = evaluateTrigger(state, snapshot("2026-12-05T00:01:30.000Z", 0.8, 1000, 1000), WIF_ENVELOPE);
  assert.equal(result.decision.fire, false);
  assert.equal(result.decision.stopConfirmations, 1);
});

test("trailing high follows a new high", () => {
  let state = stateAtStart();
  let result = evaluateTrigger(state, snapshot("2026-12-05T00:00:30.000Z", 1.2, 1000, 1000), WIF_ENVELOPE);
  state = result.state;
  assert.equal(result.decision.trailingHighUsd, 1.2);

  result = evaluateTrigger(state, snapshot("2026-12-05T00:01:00.000Z", 0.96, 1000, 1000), WIF_ENVELOPE);
  state = result.state;
  assert.equal(result.decision.fire, false);
  assert.equal(result.decision.drawdownPercent, 20);
  assert.equal(result.decision.stopConfirmations, 1);

  result = evaluateTrigger(state, snapshot("2026-12-05T00:01:30.000Z", 0.96, 1000, 1000), WIF_ENVELOPE);
  assert.equal(result.decision.fire, true);
});

test("liquidity drop needs two confirmations and fires at 30 percent", () => {
  let state = stateAtStart();
  let result = evaluateTrigger(state, snapshot("2026-12-05T00:00:30.000Z", 1, 700, 700), WIF_ENVELOPE);
  state = result.state;
  assert.equal(result.decision.fire, false);
  assert.equal(result.decision.depthDropPercent, 30);
  assert.equal(result.decision.liquidityConfirmations, 1);

  result = evaluateTrigger(state, snapshot("2026-12-05T00:01:00.000Z", 1, 700, 700), WIF_ENVELOPE);
  assert.equal(result.decision.fire, true);
  assert.deepEqual(result.decision.reasons, ["liquidity_drop"]);
});

test("a 29 percent depth drop does not fire", () => {
  let state = stateAtStart();
  for (let i = 1; i <= 3; i++) {
    const result = evaluateTrigger(
      state,
      snapshot(`2026-12-05T00:0${i}:00.000Z`, 1, 710, 710),
      WIF_ENVELOPE,
    );
    state = result.state;
    assert.equal(result.decision.fire, false);
    assert.ok(Math.abs(result.decision.depthDropPercent - 29) < 1e-9);
  }
});

test("only qualifying pools count toward depth", () => {
  const extra = pool("noise-pool", 10_000_000);
  let state = stateAtStart();
  const result = evaluateTrigger(
    state,
    snapshot("2026-12-05T00:00:30.000Z", 1, 700, 700, [extra]),
    WIF_ENVELOPE,
  );
  state = result.state;
  assert.equal(result.decision.aggregateDepthUsd, 1400);
  assert.equal(result.decision.liquidityPoolsSeen, 2);
});

test("the liquidity guard pauses when a qualifying pool is missing", () => {
  const snapshotMissingPool: MarketSnapshot = {
    tokenMint: WIF_ENVELOPE.mint,
    priceUsd: 1,
    executablePriceUsd: 1,
    pools: [pool(POOL_A, 100, 1)],
    fetchedAt: "2026-12-05T00:00:30.000Z",
  };
  const state = stateAtStart();
  const result = evaluateTrigger(state, snapshotMissingPool, WIF_ENVELOPE);
  assert.equal(result.decision.liquidityPoolsSeen, 1);
  assert.equal(result.decision.liquidityConfirmations, 0);
  assert.equal(result.decision.fire, false);
});

test("a duplicate timestamp is refused", () => {
  const state = stateAtStart();
  assert.throws(
    () => evaluateTrigger(state, snapshot("2026-12-05T00:00:00.000Z", 1, 1000, 1000), WIF_ENVELOPE),
    /duplicate sample timestamp/,
  );
});

test("a zero price is refused", () => {
  const state = stateAtStart();
  assert.throws(
    () => evaluateTrigger(state, snapshot("2026-12-05T00:00:30.000Z", 0, 1000, 1000), WIF_ENVELOPE),
    /priceUsd must be a positive number/,
  );
});