import type { Envelope, PoolSnapshot } from "./types.ts";

export const WIF_MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";

export const WIF_ENVELOPE: Envelope = {
  token: "WIF",
  mint: WIF_MINT,
  decimals: 6,
  qualifyingPools: [
    "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKkirfPm5eyMx",
    "D6NdKrKNQPmRZCCnG1GqXtF7MMoHB7qR6GU5TkG59Qz1",
  ],
  minPoolDepthUsd: 50_000,
  maxPositionPctOfSmallestPool: 0.05,
  slippageCapPercent: 5,
  rule: {
    trailingStopPercent: 20,
    liquidityDropPercent: 30,
    liquidityWindowMinutes: 15,
    confirmationChecks: 2,
    confirmationIntervalSeconds: 30,
  },
};

export interface EnvelopeCheck {
  ok: boolean;
  reasons: string[];
  qualifyingPools: PoolSnapshot[];
  smallestPoolUsd: number;
  maxPositionUsd: number;
}

export function checkEnvelope(envelope: Envelope, pools: PoolSnapshot[]): EnvelopeCheck {
  const reasons: string[] = [];
  const byAddress = new Map(pools.map((pool) => [pool.address, pool]));
  const qualifying: PoolSnapshot[] = [];

  for (const address of envelope.qualifyingPools) {
    const pool = byAddress.get(address);
    if (!pool) {
      reasons.push(`missing pool ${address}`);
      continue;
    }
    if (!Number.isFinite(pool.reserveUsd) || pool.reserveUsd <= 0) {
      reasons.push(`pool ${address} has an invalid depth`);
      continue;
    }
    if (pool.reserveUsd < envelope.minPoolDepthUsd) {
      reasons.push(
        `pool ${address} depth $${pool.reserveUsd.toFixed(2)} is below the $${envelope.minPoolDepthUsd} minimum`,
      );
      continue;
    }
    qualifying.push(pool);
  }

  if (qualifying.length !== envelope.qualifyingPools.length) {
    reasons.push(
      `expected ${envelope.qualifyingPools.length} qualifying pools, found ${qualifying.length}`,
    );
  }

  const smallestPoolUsd =
    qualifying.length > 0 ? Math.min(...qualifying.map((pool) => pool.reserveUsd)) : 0;
  const maxPositionUsd = smallestPoolUsd * envelope.maxPositionPctOfSmallestPool;

  return {
    ok: reasons.length === 0,
    reasons,
    qualifyingPools: qualifying,
    smallestPoolUsd,
    maxPositionUsd,
  };
}