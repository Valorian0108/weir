import { appendFileSync, mkdirSync } from "node:fs";
import { CoinGeckoClient } from "../data/coingecko.ts";
import { WIF_ENVELOPE, WIF_MINT } from "../domain/envelope.ts";
import { aggregateDepth } from "../domain/trigger.ts";
import { loadApiKey } from "../data/key.ts";

const intervalMs = Number(process.env.COLLECT_INTERVAL_MS ?? 30_000);
const outPath = process.env.COLLECT_OUT ?? "data/depth.jsonl";

if (!Number.isFinite(intervalMs) || intervalMs < 5_000) {
  throw new Error("COLLECT_INTERVAL_MS must be at least 5000");
}

mkdirSync("data", { recursive: true });
const client = new CoinGeckoClient({ apiKey: loadApiKey() });
let busy = false;

async function poll(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const { token, pools } = await client.getTokenPools(WIF_MINT);
    const depth = aggregateDepth(pools, WIF_ENVELOPE.qualifyingPools);
    const line = {
      at: new Date().toISOString(),
      priceUsd: token.priceUsd,
      aggregateDepthUsd: depth.totalUsd,
      pools: pools.map((pool) => ({
        address: pool.address,
        name: pool.name,
        reserveUsd: pool.reserveUsd,
        priceUsd: pool.priceUsd,
      })),
    };
    appendFileSync(outPath, `${JSON.stringify(line)}\n`);
    console.log(
      `${line.at}  ${token.priceUsd}  depth ${depth.totalUsd.toFixed(2)}  pools ${depth.count}`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
  } finally {
    busy = false;
  }
}

if (process.env.COLLECT_ONCE === "1") {
  await poll();
  process.exitCode = 0;
} else {
  console.log(`collecting WIF every ${intervalMs}ms to ${outPath}`);
  void poll();
  const timer = setInterval(() => void poll(), intervalMs);

  process.on("SIGINT", () => {
    clearInterval(timer);
    console.log("collector stopped");
    process.exitCode = 0;
  });
}
