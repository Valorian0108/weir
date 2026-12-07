import {
  ago,
  formatCompactUsd,
  formatPercent,
  formatPrice,
  formatUsd,
} from "../lib/format";
import type { SignalView } from "../lib/types";
import { Bar, Chip, Sparkline } from "./ui";

export function SignalCard({
  signal,
  error,
}: {
  signal: SignalView | null;
  error: string | null;
}) {
  if (signal === null) {
    return (
      <section className="card">
        <div className="card-head">
          <span className="eyebrow">WIF signal</span>
          <Chip tone={error ? "red" : "gray"}>{error ? "Unavailable" : "Loading"}</Chip>
        </div>
        <p className="hint">
          {error ??
            "Reading the collector and CoinGecko. The first sample takes a moment."}
        </p>
      </section>
    );
  }

  const live = Date.now() - Date.parse(signal.lastSampleAt) < 90_000;
  const highLabel = signal.highSource === "coingecko" ? "24h high" : "recent high";
  const maxPositionPercent =
    signal.smallestPoolUsd > 0
      ? (signal.maxPositionUsd / signal.smallestPoolUsd) * 100
      : 0;

  return (
    <section className="card">
      <div className="card-head">
        <span className="eyebrow">WIF signal</span>
        <Chip tone={live ? "green" : "gray"}>{live ? "Live" : "Stale"}</Chip>
      </div>

      <div className="price">{formatPrice(signal.priceUsd)}</div>
      <Sparkline values={signal.spark} hot={signal.stopReached} />

      <div className="signal-stats">
        <div className="stat">
          <div className="stat-label">{highLabel}</div>
          <div className="stat-value">{formatPrice(signal.high24h)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Drawdown</div>
          <div className={`stat-value ${signal.stopReached ? "text-hot" : ""}`}>
            {formatPercent(signal.drawdownPercent)}
          </div>
          <Bar
            value={signal.drawdownPercent}
            max={Math.max(50, signal.stopPercent * 2)}
            stop={signal.stopPercent}
          />
        </div>
        <div className="stat">
          <div className="stat-label">Pool depth</div>
          <div className="stat-value">{formatCompactUsd(signal.depthUsd)}</div>
          <div className="stat-note">
            {signal.pools.length} qualifying {signal.pools.length === 1 ? "pool" : "pools"}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">15m depth drop</div>
          <div className={`stat-value ${signal.depthReached ? "text-hot" : ""}`}>
            {formatPercent(signal.depthDropPercent)}
          </div>
          <Bar
            value={signal.depthDropPercent}
            max={Math.max(60, signal.liquidityPercent * 2)}
            stop={signal.liquidityPercent}
          />
        </div>
        <div className="stat">
          <div className="stat-label">Max position</div>
          <div className="stat-value">{formatUsd(signal.maxPositionUsd)}</div>
          <div className="stat-note">
            {formatPercent(maxPositionPercent, 0)} of {formatUsd(signal.smallestPoolUsd)}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Envelope</div>
          <div className="stat-value">{signal.envelopeOk ? "Inside" : "Refused"}</div>
          <div className="stat-note">
            {signal.envelopeOk ? "WIF is supported" : "see the reasons below"}
          </div>
        </div>
      </div>

      {!signal.envelopeOk && (
        <ul className="reasons">
          {signal.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}

      {(signal.stopReached || signal.depthReached) && (
        <p className="signal-alert">
          <span className="signal-alert-dot" aria-hidden="true" />
          {signal.stopReached ? "The stop has reached its threshold." : ""}
          {signal.stopReached && signal.depthReached ? " " : ""}
          {signal.depthReached ? "The liquidity guard has reached its threshold." : ""}
          {" "}The keeper needs two checks to confirm.
        </p>
      )}

      <p className="signal-foot">
        <span>{signal.attribution}</span>
        <span>sample {ago(signal.lastSampleAt)}</span>
      </p>
      {signal.degraded && (
        <p className="hint">
          CoinGecko returned no 24h high; the high comes from the collector window.
        </p>
      )}
    </section>
  );
}