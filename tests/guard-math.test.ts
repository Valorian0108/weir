import assert from "node:assert/strict";
import { test } from "node:test";

import { floorOut, usdcOut } from "../src/guard-chain/math.ts";

test("WIF six decimals", () => {
  // 5,000 WIF at $0.1236 is 618 USDC.
  assert.equal(usdcOut(5_000n * 1_000_000n, 12_360_000n, -8, 6, 6), 618_000_000n);
});

test("PEPE four decimals", () => {
  // 100,000,000 PEPE at $0.00000368 is 368 USDC.
  assert.equal(usdcOut(100_000_000n * 10_000n, 368n, -8, 4, 6), 368_000_000n);
});

test("PEPE at the six decimal test mint", () => {
  assert.equal(usdcOut(100_000_000n * 1_000_000n, 368n, -8, 6, 6), 368_000_000n);
});

test("SOL nine decimals", () => {
  // 10 SOL at $60.28 is 602.80 USDC.
  assert.equal(usdcOut(10n * 1_000_000_000n, 6_028_000_000n, -8, 9, 6), 602_800_000n);
});

test("BONK at exponent -11", () => {
  // 10,000,000 BONK at $0.000001924 is 19.24 USDC.
  assert.equal(usdcOut(10_000_000n * 100_000n, 192_400n, -11, 5, 6), 19_240_000n);
});

test("DOGE eight decimals", () => {
  // 1,000 DOGE at $0.0494 is 49.40 USDC.
  assert.equal(usdcOut(1_000n * 100_000_000n, 4_940_000n, -8, 8, 6), 49_400_000n);
});

test("the floor is ninety five percent", () => {
  assert.equal(floorOut(618_000_000n, 500), 587_100_000n);
});

test("a zero price is refused", () => {
  assert.throws(() => usdcOut(1_000_000n, 0n, -8, 6, 6));
});