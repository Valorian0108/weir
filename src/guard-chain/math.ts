export function usdcOut(
  amount: bigint,
  price: bigint,
  exponent: number,
  tokenDecimals: number,
  usdcDecimals: number,
): bigint {
  if (price <= 0n) {
    throw new Error("price must be positive");
  }
  const product = amount * price;
  const scale = tokenDecimals - exponent;
  if (usdcDecimals >= scale) {
    return product * 10n ** BigInt(usdcDecimals - scale);
  }
  return product / 10n ** BigInt(scale - usdcDecimals);
}

export function floorOut(expected: bigint, slippageBps: number): bigint {
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 10_000) {
    throw new Error(`slippage bps out of range: ${slippageBps}`);
  }
  return (expected * BigInt(10_000 - slippageBps)) / 10_000n;
}