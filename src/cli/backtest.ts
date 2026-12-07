import { mkdirSync, writeFileSync } from "node:fs";
import { CoinGeckoClient } from "../data/coingecko.ts";
import { WIF_ENVELOPE, WIF_MINT } from "../domain/envelope.ts";
import { findDrawdowns, replayPriceStop } from "../backtest/replay.ts";
import type { OhlcvPoint } from "../domain/types.ts";
import { loadApiKey } from "../data/key.ts";

const MAIN_POOL = WIF_ENVELOPE.qualifyingPools[0];

function pct(value: number): string {
  return `${value.toFixed(2)}%`;
}

function money(value: number): string {
  return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

async function main(): Promise<void> {
  const client = new CoinGeckoClient({ apiKey: loadApiKey() });
  const daily = await client.getPoolOhlcv(MAIN_POOL, "day", 1, 365);
  const events = findDrawdowns(daily, 5);
  const results = [];

  console.log(`WIF backtest, ${events.length} drawdown events`);
  console.log("close-based; hourly candles; live polling is 30 seconds");
  console.log("");

  for (const event of events) {
    const troughSeconds = Math.floor(Date.parse(event.troughAt) / 1000);
    const beforeTimestamp = Math.min(
      troughSeconds + 86_400,
      Math.floor(Date.now() / 1000),
    );
    let hourly: OhlcvPoint[] = [];
    let replay: ReturnType<typeof replayPriceStop>;
    try {
      hourly = await client.getPoolOhlcv(
        MAIN_POOL,
        "hour",
        1,
        1000,
        beforeTimestamp,
      );
      replay = replayPriceStop(hourly, WIF_ENVELOPE);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(
        `${event.troughAt.slice(0, 10)} ${pct(event.drawdownPercent)}  DATA UNAVAILABLE: ${message}`,
      );
      results.push({ event, error: message });
      continue;
    }

    const fired = replay.decision.fire;
    const exitPrice = replay.decision.executablePriceUsd;
    const trailHigh = replay.decision.trailingHighUsd;
    const keptVsTrail = (exitPrice / trailHigh) * 100;
    const firedAtMs = replay.decision.firedAt ? Date.parse(replay.decision.firedAt) : Number.NaN;
    const afterTrigger = Number.isNaN(firedAtMs)
      ? []
      : hourly.filter((candle) => Date.parse(candle.at) >= firedAtMs);
    const replayLow =
      afterTrigger.length > 0
        ? Math.min(...afterTrigger.map((candle) => candle.low))
        : event.troughPrice;
    const savedVsReplayLow = ((exitPrice / replayLow) - 1) * 100;

    console.log(
      `${event.troughAt.slice(0, 10)}  daily drop ${pct(event.drawdownPercent)}  ` +
        `trail high ${money(trailHigh)}  ` +
        (fired
          ? `FIRED ${money(exitPrice)}  kept ${pct(keptVsTrail)} of trail  low after ${money(replayLow)}  +${pct(savedVsReplayLow)} vs low`
          : "NO TRIGGER"),
    );

    results.push({
      event,
      fired,
      firedAt: replay.decision.firedAt,
      exitPrice,
      trailHigh,
      keptVsTrail,
      replayLow,
      savedVsReplayLow,
      reason: replay.decision.reasons,
    });
  }

  const fired = results.filter((item) => "fired" in item && item.fired);
  if (fired.length > 0) {
    const averageKept =
      fired.reduce((sum, item) => sum + (item as { keptVsTrail: number }).keptVsTrail, 0) /
      fired.length;
    console.log("");
    console.log(`fired ${fired.length} of ${results.length}; average kept vs trail high ${pct(averageKept)}`);
  }

  console.log("");
  console.log("Data by Coingecko API");
  mkdirSync("data", { recursive: true });
  writeFileSync(
    "data/backtest.json",
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        token: "WIF",
        mint: WIF_MINT,
        mainPool: MAIN_POOL,
        method: "close-based, hourly candles, two-close confirmation",
        results,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("saved data/backtest.json");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
