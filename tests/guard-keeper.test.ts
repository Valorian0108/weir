import assert from "node:assert/strict";
import { test } from "node:test";

import { observe, type GuardRules, type GuardSample } from "../src/keeper/guard.ts";

const rules: GuardRules = { stopPercent: 20, liquidityPercent: 30 };

function sample(priceUsd: number, depthUsd: number, fetchedAt: string): GuardSample {
  return { priceUsd, depthUsd, fetchedAt };
}

test("the first sample sets the high and does not fire", () => {
  const result = observe(null, sample(100, 1_000, "t1"), rules);
  assert.equal(result.fire, false);
  assert.equal(result.watch.high, 100);
  assert.equal(result.watch.depthHigh, 1_000);
  assert.equal(result.watch.confirmations, 0);
});

test("a 20 percent drop fires after two checks", () => {
  let watch = observe(null, sample(100, 1_000, "t1"), rules).watch;
  const first = observe(watch, sample(80, 1_000, "t2"), rules);
  assert.equal(first.fire, false);
  assert.equal(first.watch.confirmations, 1);
  watch = first.watch;
  const second = observe(watch, sample(79, 1_000, "t3"), rules);
  assert.equal(second.fire, true);
  assert.equal(second.watch.confirmations, 2);
});

test("19.9 percent does not fire", () => {
  let watch = observe(null, sample(100, 1_000, "t1"), rules).watch;
  for (const at of ["t2", "t3", "t4"]) {
    const result = observe(watch, sample(80.1, 1_000, at), rules);
    assert.equal(result.fire, false);
    watch = result.watch;
  }
  assert.equal(watch.confirmations, 0);
});

test("a recovery resets the confirmations", () => {
  let watch = observe(null, sample(100, 1_000, "t1"), rules).watch;
  watch = observe(watch, sample(80, 1_000, "t2"), rules).watch;
  assert.equal(watch.confirmations, 1);
  watch = observe(watch, sample(90, 1_000, "t3"), rules).watch;
  assert.equal(watch.confirmations, 0);
  watch = observe(watch, sample(80, 1_000, "t4"), rules).watch;
  assert.equal(watch.confirmations, 1);
  const result = observe(watch, sample(80, 1_000, "t5"), rules);
  assert.equal(result.fire, true);
});

test("a 30 percent depth drop fires even when the price is flat", () => {
  let watch = observe(null, sample(100, 1_000, "t1"), rules).watch;
  const first = observe(watch, sample(100, 700, "t2"), rules);
  assert.equal(first.fire, false);
  assert.equal(first.watch.confirmations, 1);
  watch = first.watch;
  const second = observe(watch, sample(100, 690, "t3"), rules);
  assert.equal(second.fire, true);
});

test("the same sample is not counted twice", () => {
  let watch = observe(null, sample(100, 1_000, "t1"), rules).watch;
  watch = observe(watch, sample(80, 1_000, "t2"), rules).watch;
  assert.equal(watch.confirmations, 1);
  const repeated = observe(watch, sample(80, 1_000, "t2"), rules);
  assert.equal(repeated.fire, false);
  assert.equal(repeated.watch.confirmations, 1);
});

test("a new high moves the line up", () => {
  let watch = observe(null, sample(100, 1_000, "t1"), rules).watch;
  watch = observe(watch, sample(110, 1_000, "t2"), rules).watch;
  assert.equal(watch.high, 110);
  const drop = observe(watch, sample(88, 1_000, "t3"), rules);
  assert.equal(drop.fire, false);
  assert.equal(drop.watch.confirmations, 1);
  watch = drop.watch;
  const next = observe(watch, sample(88, 1_000, "t4"), rules);
  assert.equal(next.fire, true);
});