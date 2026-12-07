import { CoinGeckoClient } from "../data/coingecko.ts";
import { WIF_ENVELOPE, WIF_MINT, checkEnvelope } from "../domain/envelope.ts";
import { loadApiKey } from "../data/key.ts";

function pct(value: number): string {
  return `${value.toFixed(2)}%`;
}

function money(value: number): string {
  return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

async function main(): Promise<void> {
  const client = new CoinGeckoClient({ apiKey: loadApiKey() });
  const { token, pools } = await client.getTokenPools(WIF_MINT);
  const envelope = checkEnvelope(WIF_ENVELOPE, pools);
  const mainPool = WIF_ENVELOPE.qualifyingPools[0];
  const candles = await client.getPoolOhlcv(mainPool, "minute", 5, 288);
  if (candles.length === 0) {
    throw new Error("CoinGecko returned no OHLCV candles");
  }
  const high24h = Math.max(...candles.map((candle) => candle.high));
  const drawdown = ((high24h - token.priceUsd) / high24h) * 100;

  console.log("WIF signal");
  console.log(`price          ${money(token.priceUsd)}`);
  console.log(`24h high       ${money(high24h)}`);
  console.log(`drawdown       ${pct(drawdown)}`);
  console.log(`pools          ${pools.length}`);
  for (const pool of pools) {
    console.log(`  ${pool.name.padEnd(14)} ${money(pool.reserveUsd)}`);
  }
  console.log(`envelope       ${envelope.ok ? "OK" : "REFUSED"}`);
  for (const reason of envelope.reasons) {
    console.log(`  ${reason}`);
  }
  console.log(`max position   ${money(envelope.maxPositionUsd)}`);
  console.log(`stop           ${WIF_ENVELOPE.rule.trailingStopPercent}% trailing`);
  console.log(
    `stop status    ${drawdown >= WIF_ENVELOPE.rule.trailingStopPercent ? "condition met, confirmation needs the collector" : "watching"}`,
  );
  console.log("liquidity      needs the collector, no depth history yet");
  console.log("");
  console.log("Data by Coingecko API");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
