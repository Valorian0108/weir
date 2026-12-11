"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { Transaction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import type { GuardStateView, GuardTokenView } from "../../src/server/guard/state.ts";
import {
  ago,
  formatCompactUsd,
  formatDate,
  formatDateTime,
  formatInputUnits,
  formatUnits,
  formatUsd,
  shortKey,
} from "../lib/format";
import { TokenSelect } from "./TokenSelect";

const POLL_MS = 10_000;
const DECIMALS = 6;
const KNOWN_TOKENS = [
  { symbol: "WIF", name: "dogwifhat" },
  { symbol: "SOL", name: "Solana" },
  { symbol: "BONK", name: "Bonk" },
  { symbol: "DOGE", name: "Dogecoin" },
  { symbol: "PEPE", name: "Pepe" },
  { symbol: "DEMO", name: "Demo token" },
] as const;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error ?? "request failed");
  }
  return data;
}

function usdText(value: number): string {
  return formatUsd(value, 2);
}

function tokenText(value: string | bigint, digits = 2): string {
  return formatUnits(value, DECIMALS, digits);
}

function fullToken(value: string | bigint): string {
  return formatInputUnits(value, DECIMALS);
}

function priceText(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return "-";
  }
  if (value >= 1) {
    return formatUsd(value, 2);
  }
  if (value >= 0.01) {
    return `$${value.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}`;
  }
  return `$${value.toFixed(8).replace(/0+$/, "").replace(/\.$/, "")}`;
}

function dateText(seconds: string | bigint): string {
  return formatDate(new Date(Number(seconds) * 1_000).toISOString());
}

function moveText(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) < 0.05) {
    return "flat in 24 hours";
  }
  return `${value > 0 ? "up" : "down"} ${Math.abs(value).toFixed(1)}% in 24 hours`;
}

function compactToken(value: string | bigint, decimals = DECIMALS): string {
  const amount = Number(value) / 10 ** decimals;
  if (!Number.isFinite(amount) || amount <= 0) {
    return "0";
  }
  if (amount >= 1e9) {
    return `${(amount / 1e9).toFixed(1).replace(/\.0$/, "")}B`;
  }
  if (amount >= 1e6) {
    return `${(amount / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (amount >= 1e3) {
    return `${(amount / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return amount.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function inputAmountText(value: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) {
    return value;
  }
  return amount.toLocaleString("en-US", { maximumFractionDigits: DECIMALS });
}

function timeText(seconds: string | bigint): string {
  return formatDateTime(new Date(Number(seconds) * 1_000).toISOString());
}

function timeTextIso(iso: string): string {
  return formatDateTime(iso);
}

type TagTone = "watching" | "exited" | "stopped" | "neutral";

function Tag({ tone, children }: { tone: TagTone; children: ReactNode }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

type DotTone = "green" | "amber" | "red" | "muted";

function StatusDot({ tone }: { tone: DotTone }) {
  return <span className={`dot dot-${tone}`} aria-hidden="true" />;
}

function OrderTag({ order }: { order: GuardTokenView["order"] }) {
  if (order === null) {
    return <Tag tone="neutral">Not set</Tag>;
  }
  if (order.status === "active") {
    return <Tag tone="watching">Monitoring</Tag>;
  }
  if (order.status === "exited") {
    return <Tag tone="exited">Sold</Tag>;
  }
  return <Tag tone="neutral">Cancelled</Tag>;
}

function WalletButton({
  variant = "topbar",
}: {
  variant?: "topbar" | "order" | "intro";
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <span className={`wallet-placeholder wallet-placeholder-${variant}`} aria-hidden="true">
        Connect
      </span>
    );
  }

  return <WalletMultiButton className="wallet-button" />;
}

function TokenRow({
  token,
  selected,
  showBalance,
  onSelect,
}: {
  token: GuardTokenView;
  selected: boolean;
  showBalance: boolean;
  onSelect: () => void;
}) {
  const move = Number.isFinite(token.change24h) ? token.change24h : 0;
  const moveLabel = `${move > 0 ? "+" : ""}${move.toFixed(1)}% 24h`;
  return (
    <button
      type="button"
      className={`token-row ${selected ? "selected" : ""}`}
      onClick={onSelect}
      aria-current={selected ? "true" : undefined}
    >
      <span className="token-id">
        <span className="token-symbol">{token.symbol}</span>
        <span className="token-name">{token.name}</span>
      </span>
      <span className="token-market">
        <span className="token-price">{priceText(token.priceUsd)}</span>
        <span className="token-move">{moveLabel}</span>
      </span>
      {showBalance && (
        <span
          className="token-balance"
          title={`${fullToken(token.balance)} ${token.symbol}`}
        >
          <span className="token-value">{usdText(token.balanceUsd)}</span>
          <span className="token-amount">
            {compactToken(token.balance)} {token.symbol}
          </span>
        </span>
      )}
      <OrderTag order={token.order} />
      <span className="chev" aria-hidden="true">
        ›
      </span>
    </button>
  );
}

function TokenPlaceholder({ symbol, name }: { symbol: string; name: string }) {
  return (
    <div className="token-row placeholder">
      <span className="token-id">
        <span className="token-symbol">{symbol}</span>
        <span className="token-name">{name}</span>
      </span>
      <span className="token-market">
        <span className="token-price">...</span>
        <span className="token-move">reading</span>
      </span>
      <span className="tag tag-neutral">Reading</span>
      <span className="chev" aria-hidden="true">
        ›
      </span>
    </div>
  );
}

function Rules({ rules, expiry }: { rules: GuardStateView["rules"]; expiry: string | bigint | null }) {
  return (
    <div className="rule-grid">
      <div className="rule">
        <div className="rule-label">The stop</div>
        <div className="rule-value">{rules.stopPercent}%</div>
        <div className="rule-note">from its highest price</div>
      </div>
      <div className="rule">
        <div className="rule-label">The pool</div>
        <div className="rule-value">{rules.liquidityPercent}%</div>
        <div className="rule-note">of its depth</div>
      </div>
      <div className="rule">
        <div className="rule-label">The most price loss</div>
        <div className="rule-value">{rules.slippagePercent}%</div>
        <div className="rule-note">below the sell price</div>
      </div>
      <div className="rule">
        <div className="rule-label">{expiry === null ? "The order lasts" : "The order ends"}</div>
        <div className="rule-value rule-date">
          {expiry === null ? `${rules.expiryDays} days` : dateText(expiry)}
        </div>
        <div className="rule-note">{expiry === null ? "after you set it" : "it stops watching"}</div>
      </div>
    </div>
  );
}

function SaleSummary({
  amountText,
  symbol,
  trigger,
  gross,
  floor,
  pending = false,
  note = false,
}: {
  amountText: string;
  symbol: string;
  trigger: number;
  gross: number;
  floor: number;
  pending?: boolean;
  note?: boolean;
}) {
  if (pending) {
    return (
      <p className="sale-pending">The monitor sets the sell price on its first check.</p>
    );
  }
  if (amountText.length === 0 || !Number.isFinite(trigger) || trigger <= 0) {
    return null;
  }
  return (
    <div className="sale-summary">
      <p>
        Sell <strong>{amountText} {symbol}</strong> if {symbol} falls to{" "}
        <strong>{priceText(trigger)}</strong>.
      </p>
      <p>
        You get about <strong>{usdText(gross)} USDC</strong>, and no less than{" "}
        <strong>{usdText(floor)}</strong>.
      </p>
      {note && (
        <p className="sale-note">
          If the price rises, the sell price rises with it. You keep the gain until it sells.
        </p>
      )}
    </div>
  );
}

interface OrderCardProps {
  token: GuardTokenView;
  wallet: string | null;
  busy: string | null;
  amount: string;
  onAmount: (value: string) => void;
  onMax: () => void;
  onSet: () => void;
  onCancel: () => void;
  onClose: () => void;
  confirmCancel: boolean;
  setConfirmCancel: (value: boolean) => void;
  rules: GuardStateView["rules"];
}

function OrderCard({
  token,
  wallet,
  busy,
  amount,
  onAmount,
  onMax,
  onSet,
  onCancel,
  onClose,
  confirmCancel,
  setConfirmCancel,
  rules,
}: OrderCardProps) {
  const order = token.order;
  const demo = order !== null && order.stopBps !== 2000;
  const activeRules =
    order === null
      ? rules
      : {
          ...rules,
          stopPercent: order.stopBps / 100,
          liquidityPercent: order.liquidityDropBps / 100,
          slippagePercent: order.slippageBps / 100,
        };
  const amountValue = Number(amount);
  const amountValid = amount.trim().length > 0 && Number.isFinite(amountValue) && amountValue > 0;
  const usd = Number.isFinite(amountValue) ? amountValue * token.priceUsd : 0;
  const initialTrigger =
    token.priceUsd > 0 ? token.priceUsd * (1 - rules.stopPercent / 100) : 0;
  const initialGross = usd * (1 - rules.stopPercent / 100);
  const initialFloor = initialGross * (1 - rules.slippagePercent / 100);
  const maxRaw = BigInt(token.maxTokens);

  const head = (
    <div className="card-head">
      <span className="eyebrow">Stop order</span>
      <div className="tag-row">
        <OrderTag order={order} />
        {demo && <Tag tone="watching">Demo</Tag>}
      </div>
    </div>
  );

  if (wallet === null) {
    return (
      <section className="deck order-deck">
        {head}
        <p className="hint">
          Connect a wallet to set a stop order for {token.symbol}. You keep the {token.symbol}{" "}
          until it sells.
        </p>
        <Rules rules={rules} expiry={null} />
        <div className="order-connect">
          <WalletButton variant="order" />
        </div>
      </section>
    );
  }

  if (order === null) {
    return (
      <section className="deck order-deck">
        {head}
        <p className="hint">
          {token.demo
            ? "This is the demo token. Its price drops 20 percent after the first check, so you can watch the monitor sell. The sale pays real test USDC."
            : "Set the amount to sell. The monitor sells this amount if the price falls to your sell price."}
        </p>
        <div className="amount-field">
          <label className="field-label" htmlFor="amount">
            Amount to sell
          </label>
          <div className="input-row">
            <input
              id="amount"
              className="input input-amount"
              inputMode="decimal"
              value={amount}
              onChange={(event) => onAmount(event.target.value)}
            />
            <span className="suffix">{token.symbol}</span>
          </div>
          <button type="button" className="max-button" onClick={onMax} disabled={maxRaw <= 0n}>
            Max
          </button>
          <div className="amount-usd">
            {amountValid
              ? `${inputAmountText(amount)} ${token.symbol} is worth ${usdText(usd)} now.`
              : "Enter an amount."}
          </div>
          <div className="field-hint">
            {token.balance !== "0"
              ? `You hold ${tokenText(token.balance)} ${token.symbol}.`
              : "Get test tokens from the token list."}
          </div>
        </div>
        <SaleSummary
          amountText={amountValid ? inputAmountText(amount) : ""}
          symbol={token.symbol}
          trigger={initialTrigger}
          gross={initialGross}
          floor={initialFloor}
          note
        />
        <Rules rules={rules} expiry={null} />
        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={busy !== null || !amountValid}
          onClick={onSet}
        >
          {busy === "order" ? "Setting..." : "Set stop order"}
        </button>
        <p className="permission">You keep the {token.symbol}. You can cancel anytime.</p>
      </section>
    );
  }

  if (order.status === "active") {
    const amountNum = Number(order.amount) / 10 ** DECIMALS;
    const trigger =
      token.watchHigh !== null ? token.watchHigh * (1 - order.stopBps / 10_000) : 0;
    const gross = amountNum * trigger;
    const floor = gross * (1 - order.slippageBps / 10_000);
    return (
      <section className="deck order-deck">
        {head}
        <div className="amount">
          <span>{tokenText(order.amount)}</span>
          <span className="amount-unit">{token.symbol}</span>
        </div>
        <p className="hint">Worth about {usdText(order.amountUsd)} at the current price.</p>
        <SaleSummary
          amountText={tokenText(order.amount)}
          symbol={token.symbol}
          trigger={trigger}
          gross={gross}
          floor={floor}
          pending={token.watchHigh === null}
        />
        <Rules rules={activeRules} expiry={order.expiry} />
        <div className="actions">
          <span className="permission">
            You keep the {token.symbol}. The permission is only for this amount.
          </span>
          <button
            type="button"
            className="text-link text-danger"
            onClick={() => setConfirmCancel(true)}
          >
            Cancel order
          </button>
        </div>
        {confirmCancel && (
          <div className="confirm">
            <p>
              Cancel removes the app's permission to sell this {token.symbol}. The {token.symbol}{" "}
              stays in your wallet.
            </p>
            <div className="confirm-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy !== null}
                onClick={onCancel}
              >
                {busy === "cancel" ? "Cancelling..." : "Yes, cancel"}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmCancel(false)}
              >
                Keep the order
              </button>
            </div>
          </div>
        )}
      </section>
    );
  }

  if (order.status === "exited") {
    return (
      <section className="deck order-deck">
        {head}
        <p className="hint">
          The order sold. Close it to reclaim the account. You can set a new order after.
        </p>
        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={busy !== null}
          onClick={onClose}
        >
          {busy === "close" ? "Closing..." : "Close order"}
        </button>
      </section>
    );
  }

  return (
    <section className="deck order-deck">
      {head}
      <p className="hint">
        Cancelled. The permission is removed. Close the order to reclaim the account.
      </p>
      <button
        type="button"
        className="btn btn-primary btn-full"
        disabled={busy !== null}
        onClick={onClose}
      >
        {busy === "close" ? "Closing..." : "Close order"}
      </button>
    </section>
  );
}

function Monitor({
  token,
  keeper,
}: {
  token: GuardTokenView;
  keeper: GuardStateView["keeper"];
}) {
  const order = token.order;
  if (order === null || order.status !== "active") {
    return null;
  }
  const tokenKeeper = keeper.tokens[token.mint];
  const lastTick = tokenKeeper?.lastTick ?? keeper.lastTick;
  const online = keeper.online;
  const stop = order.stopBps / 100;
  const trigger =
    token.watchHigh !== null && token.watchHigh > 0
      ? token.watchHigh * (1 - stop / 100)
      : null;
  const amount = Number(order.amount) / 10 ** DECIMALS;
  const gross = trigger !== null ? amount * trigger : null;
  const floor =
    gross !== null ? gross * (1 - order.slippageBps / 10_000) : null;
  const demo = order.stopBps !== 2000;
  const priceDrop =
    token.watchHigh !== null && token.watchHigh > 0
      ? Math.max(0, ((token.watchHigh - token.priceUsd) / token.watchHigh) * 100)
      : null;
  const depthDrop =
    token.watchDepthHigh !== null && token.watchDepthHigh > 0
      ? Math.max(0, ((token.watchDepthHigh - token.depthUsd) / token.watchDepthHigh) * 100)
      : null;
  return (
    <section className="deck monitor-deck">
      <div className="card-head">
        <span className="eyebrow">Monitor</span>
        <div className="tag-row">
          {demo && <Tag tone="watching">Demo</Tag>}
          <Tag tone={online ? "exited" : "watching"}>{online ? "Online" : "Offline"}</Tag>
        </div>
      </div>
      <div className="monitor-title">
        <StatusDot tone={online ? "green" : "amber"} /> Monitoring {token.symbol}
      </div>
      <p className="monitor-sub">A live monitor reads the price every 30 seconds.</p>
      <div className="signal-stats">
        <div className="stat">
          <div className="stat-label">The sell price</div>
          <div className="stat-value">{trigger !== null ? priceText(trigger) : "Setting"}</div>
        </div>
        <div className="stat">
          <div className="stat-label">The least you get</div>
          <div className="stat-value">{floor !== null ? usdText(floor) : "-"}</div>
        </div>
        <div className="stat">
          <div className="stat-label">The price</div>
          <div className="stat-value">
            {priceDrop !== null
              ? `${priceDrop.toFixed(1)}% below the high`
              : priceText(token.priceUsd)}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">The pool</div>
          <div className="stat-value">
            {depthDrop !== null
              ? `${depthDrop.toFixed(1)}% below the depth high`
              : formatCompactUsd(token.depthUsd)}
          </div>
        </div>
      </div>
      {demo && (
        <p className="monitor-demo">
          Demo order: a {stop}% stop. The real monitor and the real price.
        </p>
      )}
      <p className="monitor-note">
        {online
          ? `Two readings in a row below the sell price, and it sells. A recovery resets the count. Checked ${ago(lastTick)}.`
          : `Monitor offline. The last check was ${ago(lastTick)}. The order is not being watched.`}
      </p>
    </section>
  );
}

interface ChartPoint {
  at: string;
  close: number;
  high: number;
  low: number;
}

interface ChartView {
  points: ChartPoint[];
  high: number;
  low: number;
  current: number;
  fetchedAt: string;
}

function MarketChart({
  token,
  tokens,
  onSelect,
  apiBase,
}: {
  token: GuardTokenView;
  tokens: GuardTokenView[];
  onSelect: (symbol: string) => void;
  apiBase: string;
}) {
  const [range, setRange] = useState<"24h" | "1h">("24h");
  const [chart, setChart] = useState<ChartView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollMs = token.demo ? 5_000 : 300_000;

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(
          `${apiBase}/chart?token=${encodeURIComponent(token.symbol)}&range=${range}`,
          { cache: "no-store" },
        );
        const data = (await response.json()) as ChartView & { error?: string };
        if (!response.ok) {
          throw new Error(data.error ?? "the chart did not load");
        }
        if (!cancelled) {
          setChart(data);
          setError(null);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(messageOf(loadError));
        }
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), pollMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [token.symbol, range, pollMs]);

  const stop =
    token.order !== null && token.order.status === "active" && token.watchHigh !== null
      ? token.watchHigh * (1 - token.order.stopBps / 10_000)
      : null;
  const points = chart?.points ?? [];
  const current = token.priceUsd > 0 ? token.priceUsd : chart?.current ?? 0;
  const values = [
    ...points.map((point) => point.close),
    ...points.map((point) => point.low),
    ...points.map((point) => point.high),
    current,
    ...(stop !== null ? [stop] : []),
  ].filter((value) => Number.isFinite(value) && value > 0);
  const min = values.length > 0 ? Math.min(...values) : 0;
  const max = values.length > 0 ? Math.max(...values) : 1;
  const pad = (max - min) * 0.08 || max * 0.02 || 0.000001;
  const lo = Math.max(0, min - pad);
  const hi = max + pad;
  const W = 600;
  const H = 180;
  const x = (index: number) =>
    points.length <= 1 ? W / 2 : 3 + (index / (points.length - 1)) * (W - 6);
  const y = (value: number) => H - ((value - lo) / (hi - lo)) * H;
  const path = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(point.close).toFixed(1)}`)
    .join(" ");
  const area = points.length > 1 ? `${path} L ${W},${H} L 0,${H} Z` : "";
  const stopY = stop !== null ? y(stop) : null;

  return (
    <section className="deck market-deck">
      <div className="card-head">
        <span className="eyebrow">{token.demo ? "Demo market" : "Market"}</span>
        <div className="chart-controls">
          <TokenSelect tokens={tokens} value={token.symbol} onChange={onSelect} />
          <div className="range" role="group" aria-label="Range">
            <button
              type="button"
              className={range === "24h" ? "on" : ""}
              onClick={() => setRange("24h")}
            >
              24h
            </button>
            <button
              type="button"
              className={range === "1h" ? "on" : ""}
              onClick={() => setRange("1h")}
            >
              1h
            </button>
          </div>
        </div>
      </div>
      <div className="price">{priceText(current)}</div>
      <div className="detail-change">{moveText(token.change24h)}</div>
      {chart !== null ? (
        <svg
          className="chart-svg"
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${token.demo ? "Simulated " : ""}${token.symbol} price over the ${range === "24h" ? "last 24 hours" : "last hour"}`}
        >
          {area.length > 0 && <path className="chart-area" d={area} />}
          <path className="chart-line" d={path} />
          {stopY !== null && (
            <line className="chart-stop" x1={0} x2={W} y1={stopY} y2={stopY} />
          )}
          <circle
            className="chart-dot"
            cx={points.length > 0 ? x(points.length - 1) : W - 3}
            cy={Math.max(0, Math.min(H, y(current)))}
            r={3}
          />
        </svg>
      ) : (
        <div className="chart-empty">
          {error !== null
            ? "The chart is not available. The price is still live."
            : "Reading the chart."}
        </div>
      )}
      <div className="chart-legend">
        <span>
          <span className="dot legend-cobalt" /> {token.demo ? "The demo price" : "The market"}
        </span>
        {stop !== null && (
          <span>
            <span className="dot legend-warn" /> The sell price {priceText(stop)}
          </span>
        )}
        <span>{range === "24h" ? "The last 24 hours" : "The last hour"}</span>
      </div>
      <div className="signal-stats">
        <div className="stat">
          <div className="stat-label">The high</div>
          <div className="stat-value">{priceText(chart?.high ?? token.high24h)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">The low</div>
          <div className="stat-value">{priceText(chart?.low ?? 0)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">The pool</div>
          <div className="stat-value">{formatCompactUsd(token.depthUsd)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">The move</div>
          <div className="stat-value">
            {token.change24h > 0 ? "+" : ""}
            {token.change24h.toFixed(1)}%
          </div>
        </div>
      </div>
      <p className="signal-foot">
        <span>{token.demo ? "Simulated demo price" : "Data by Coingecko API"}</span>
        <span>{chart !== null ? timeTextIso(chart.fetchedAt) : ""}</span>
      </p>
    </section>
  );
}

function Receipt({ token }: { token: GuardTokenView }) {
  const receipt = token.receipt;
  if (receipt === null) {
    return null;
  }
  const price = Number(receipt.price) / 10 ** (-receipt.exponent);
  const trigger =
    receipt.triggerPrice !== null
      ? Number(receipt.triggerPrice) / 10 ** (-receipt.exponent)
      : null;
  return (
    <section className="deck receipt-deck">
      <div className="card-head">
        <span className="eyebrow">Receipt</span>
        <Tag tone="exited">Sold</Tag>
      </div>
      <p className="receipt-line">
        When {token.symbol} hit the sell price, it sold{" "}
        <strong>
          {tokenText(receipt.amountIn)} {token.symbol}
        </strong>{" "}
        for <strong>{usdText(Number(receipt.amountOut) / 1_000_000)} USDC</strong>.
      </p>
      <div className="receipt-meta">
        {trigger !== null && <span>Sell price {priceText(trigger)}</span>}
        <span>Filled at {priceText(price)}</span>
        {receipt.timestamp !== null && <span>{timeText(receipt.timestamp)}</span>}
        {receipt.signature !== null && (
          <a
            href={`https://explorer.solana.com/tx/${receipt.signature}?cluster=devnet`}
            target="_blank"
            rel="noreferrer"
          >
            Signature {shortKey(receipt.signature)}
          </a>
        )}
        {receipt.slot !== null && <span>Slot {receipt.slot}</span>}
      </div>
    </section>
  );
}

function Activity({ token }: { token: GuardTokenView }) {
  const checks = token.activity.filter((entry) => entry.text.startsWith("Monitoring "));
  const latestCheck = checks.length > 0 ? checks[checks.length - 1] : null;
  const events = token.activity.filter((entry) => !entry.text.startsWith("Monitoring "));
  const rows = [...events, ...(latestCheck !== null ? [latestCheck] : [])]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-8);
  const empty = rows.length === 0;
  return (
    <section className="deck activity">
      <div className="card-head">
        <span className="eyebrow">Activity</span>
        {!empty && (
          <Tag tone="neutral">{token.order?.status === "active" ? "Live" : "Past"}</Tag>
        )}
      </div>
      <div className="log">
        {empty ? (
          <p className="hint">
            {token.order?.status === "active"
              ? "The first check appears within 30 seconds."
              : token.order !== null
                ? "No checks were written for this order."
                : "No checks yet."}
          </p>
        ) : (
          [...rows].reverse().map((entry, index) => {
            const tone = entry.text.includes("did not")
              ? "dot-red"
              : entry.text.includes("Sold")
                ? "dot-green"
                : entry.text.includes("sell price") || entry.text.includes("ended")
                  ? "dot-amber"
                  : "dot-muted";
            return (
              <div className="log-row" key={`${entry.at}-${index}`}>
                <span className="log-time">
                  {new Date(entry.at).toLocaleTimeString("en-GB", { hour12: false })}
                </span>
                <span className={`log-dot ${tone}`} />
                <span className="log-message">{entry.text}</span>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

function DevnetTools({
  token,
  wallet,
  busy,
  devnet,
  onTest,
  onDemo,
  onDrop,
  onReset,
}: {
  token: GuardTokenView;
  wallet: string | null;
  busy: string | null;
  devnet: boolean;
  onTest: () => void;
  onDemo: () => void;
  onDrop: () => void;
  onReset: () => void;
}) {
  const order = token.order;
  if (wallet === null || !devnet) {
    return null;
  }
  const active = order?.status === "active";
  const demo = order !== null && order.stopBps !== 2000;
  const stop = order !== null ? order.stopBps / 100 : 3;
  return (
    <section className="deck devnet-deck">
      <div className="card-head">
        <span className="eyebrow">Devnet tools</span>
        {demo && <Tag tone="watching">Demo</Tag>}
      </div>
      <p className="devnet-note">
        The manual price is devnet only. Create an order, then push this token's price to your
        sell price. After a sale, press Reset price so the next order starts from the market
        price again.
      </p>
      <div className="devnet-actions">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy !== null || !active}
          onClick={onDrop}
        >
          {busy === "drop" ? "Dropping..." : "Simulate the drop"}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy !== null}
          onClick={onReset}
        >
          {busy === "reset" ? "Resetting..." : "Reset price"}
        </button>
      </div>
      {!token.demo &&
        (active ? (
          <>
            <p className="devnet-note">
              {demo ? `This is a demo order with a ${stop}% stop. ` : ""}
              The test exit sells now at the live price. It is not the monitor.
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy !== null}
              onClick={onTest}
            >
              {busy === "test" ? "Testing..." : "Test the exit"}
            </button>
          </>
        ) : (
          <>
            <p className="devnet-note">
              A demo order sets a $25 order with a 3% stop on the real price. The real monitor
              runs it, so you can watch it sell.
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy !== null}
              onClick={onDemo}
            >
              {busy === "demo" ? "Setting..." : "Set a demo order"}
            </button>
          </>
        ))}
      {token.demo && !active && (
        <p className="devnet-note">
          The DEMO token uses the normal Set order. It is the simulated price.
        </p>
      )}
    </section>
  );
}

function Details({ token, program }: { token: GuardTokenView; program: string }) {
  const onchain =
    token.onchainPrice !== null && token.onchainExponent !== null
      ? priceText(Number(token.onchainPrice) / 10 ** (-token.onchainExponent))
      : null;
  return (
    <section className="deck details-deck">
      <details>
        <summary>Details</summary>
        <div className="detail-grid">
          <div className="detail">
            <div className="detail-label">The mint</div>
            <div className="detail-value mono">
              <a
                href={`https://explorer.solana.com/address/${token.mint}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
                title={token.mint}
              >
                {shortKey(token.mint)}
              </a>
            </div>
          </div>
          <div className="detail">
            <div className="detail-label">The order</div>
            <div className="detail-value mono">
              {token.order !== null ? (
                <a
                  href={`https://explorer.solana.com/address/${token.order.mandate}?cluster=devnet`}
                  target="_blank"
                  rel="noreferrer"
                  title={token.order.mandate}
                >
                  {shortKey(token.order.mandate)}
                </a>
              ) : (
                "Not set"
              )}
            </div>
          </div>
          <div className="detail">
            <div className="detail-label">The app</div>
            <div className="detail-value mono">
              <a
                href={`https://explorer.solana.com/address/${program}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
                title={program}
              >
                {shortKey(program)}
              </a>
            </div>
          </div>
          <div className="detail">
            <div className="detail-label">The price account</div>
            <div className="detail-value mono">
              <a
                href={`https://explorer.solana.com/address/${token.priceAccount}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
                title={token.priceAccount}
              >
                {shortKey(token.priceAccount)}
              </a>
            </div>
          </div>
          <div className="detail">
            <div className="detail-label">The last on-chain price</div>
            <div className="detail-value">
              {onchain !== null
                ? `${onchain}${token.onchainTime !== null ? ` at ${timeTextIso(token.onchainTime)}` : ""}`
                : "Not written yet"}
            </div>
          </div>
        </div>
      </details>
    </section>
  );
}

function PageHead({ state, wallet }: { state: GuardStateView | null; wallet: string | null }) {
  const active = state?.tokens.some((token) => token.order?.status === "active") ?? false;
  let sub =
    "Connect a wallet to set a stop order. You keep the token until it sells. You can cancel anytime.";
  if (wallet !== null) {
    sub = active
      ? "The monitor checks each token every 30 seconds. You can cancel any order at any time."
      : "Pick a token to set a stop order. You keep it until it sells, and you can cancel anytime.";
  }
  const online = state?.keeper.online ?? false;
  return (
    <div className="page-head">
      <div className="head-copy">
        <h1>Stop losses on your tokens.</h1>
        <p>{sub}</p>
      </div>
      <div className="head-status">
        <span className="status-capsule">
          {state === null ? (
            <span className="dot dot-muted" />
          ) : (
            <span className={`dot ${online ? "dot-green" : "dot-amber"}`} />
          )}
          {state === null ? "Reading" : online ? "Monitor online" : "Monitor offline"}
        </span>
        <span className="head-meta">
          {state === null ? "" : `checked ${ago(state.keeper.lastTick)}`}
        </span>
      </div>
    </div>
  );
}

export function GuardApp({ apiBase = "/api/guard" }: { apiBase?: string }) {
  const { connection } = useConnection();
  const { publicKey, signTransaction } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;

  const [state, setState] = useState<GuardStateView | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("token");
    if (value !== null && value.length > 0) {
      setSelected(value.toUpperCase());
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const query = wallet !== null ? `?wallet=${encodeURIComponent(wallet)}` : "";
      const response = await fetch(`${apiBase}/state${query}`, { cache: "no-store" });
      const data = (await response.json()) as GuardStateView & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "state request failed");
      }
      setState(data);
      setLoadError(null);
    } catch (refreshError) {
      setLoadError(messageOf(refreshError));
    }
  }, [wallet]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    setAmount("");
    setConfirmCancel(false);
    setError(null);
  }, [selected]);

  const token = state?.tokens.find((entry) => entry.symbol === selected) ?? null;
  const lastAmountToken = useRef<string | null>(null);

  useEffect(() => {
    if (token === null) {
      lastAmountToken.current = null;
      return;
    }
    if (token.symbol === lastAmountToken.current) {
      return;
    }
    lastAmountToken.current = token.symbol;
    if (token.priceUsd > 0) {
      setAmount(String(Math.max(1, Math.floor(500 / token.priceUsd))));
    } else {
      setAmount("");
    }
  }, [token]);

  const rules =
    state?.rules ?? { stopPercent: 20, liquidityPercent: 30, slippagePercent: 5, expiryDays: 7 };

  const select = (symbol: string | null) => {
    setSelected(symbol);
    const params = new URLSearchParams(window.location.search);
    if (symbol !== null) {
      params.set("token", symbol);
    } else {
      params.delete("token");
    }
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  };

  const requireWallet = (): string => {
    if (wallet === null) {
      throw new Error("connect a wallet first");
    }
    return wallet;
  };

  const signAndSend = useCallback(
    async (base64: string): Promise<string> => {
      if (publicKey === null || signTransaction === undefined) {
        throw new Error("connect a wallet that can sign");
      }
      const transaction = Transaction.from(Buffer.from(base64, "base64"));
      const signed = await signTransaction(transaction);
      const signature = await connection.sendRawTransaction(signed.serialize(), {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });
      await connection.confirmTransaction(signature, "confirmed");
      return signature;
    },
    [publicKey, signTransaction, connection],
  );

  const run = async (label: string, action: () => Promise<void>) => {
    setError(null);
    setBusy(label);
    try {
      await action();
      await refresh();
    } catch (actionError) {
      setError(messageOf(actionError));
    } finally {
      setBusy(null);
    }
  };

  const faucet = () =>
    run("faucet", async () => {
      await post(`${apiBase}/faucet`, { wallet: requireWallet() });
    });

  const setOrder = () =>
    run("order", async () => {
      if (token === null) {
        throw new Error("pick a token first");
      }
      const prepared = await post<{ transaction: string }>(`${apiBase}/order`, {
        wallet: requireWallet(),
        token: token.symbol,
        amount,
      });
      await signAndSend(prepared.transaction);
      await post<{ ok: boolean }>(`${apiBase}/note`, {
        wallet: requireWallet(),
        token: token.symbol,
        event: "set",
      }).catch(() => undefined);
    });

  const cancel = () =>
    run("cancel", async () => {
      if (token === null) {
        throw new Error("pick a token first");
      }
      const prepared = await post<{ transaction: string }>(`${apiBase}/cancel`, {
        wallet: requireWallet(),
        token: token.symbol,
      });
      await signAndSend(prepared.transaction);
      await post<{ ok: boolean }>(`${apiBase}/note`, {
        wallet: requireWallet(),
        token: token.symbol,
        event: "cancel",
      }).catch(() => undefined);
      setConfirmCancel(false);
    });

  const close = () =>
    run("close", async () => {
      if (token === null) {
        throw new Error("pick a token first");
      }
      const prepared = await post<{ transaction: string }>(`${apiBase}/close`, {
        wallet: requireWallet(),
        token: token.symbol,
      });
      await signAndSend(prepared.transaction);
      await post<{ ok: boolean }>(`${apiBase}/note`, {
        wallet: requireWallet(),
        token: token.symbol,
        event: "close",
      }).catch(() => undefined);
    });

  const demoOrder = () =>
    run("demo", async () => {
      if (token === null) {
        throw new Error("pick a token first");
      }
      const prepared = await post<{ transaction: string }>(`${apiBase}/order`, {
        wallet: requireWallet(),
        token: token.symbol,
        demo: true,
      });
      await signAndSend(prepared.transaction);
      await post<{ ok: boolean }>(`${apiBase}/note`, {
        wallet: requireWallet(),
        token: token.symbol,
        event: "set",
      }).catch(() => undefined);
    });

  const testExit = () =>
    run("test", async () => {
      if (token === null) {
        throw new Error("pick a token first");
      }
      await post(`${apiBase}/exit`, { wallet: requireWallet(), token: token.symbol });
    });

  const movePrice = (action: "drop" | "reset") =>
    run(action, async () => {
      if (token === null) {
        throw new Error("pick a token first");
      }
      await post(`${apiBase}/devnet`, {
        wallet: requireWallet(),
        token: token.symbol,
        action,
      });
    });

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span className="brand-word">Weir</span>
          </div>
          <div className="topbar-right">
            <span className="network">
              <span className="network-dot" aria-hidden="true" />
              Devnet
            </span>
            <WalletButton variant="topbar" />
          </div>
        </div>
      </header>

      <main className="page">
        {token === null && <PageHead state={state} wallet={wallet} />}

        {loadError !== null && (
          <div className="banner" role="alert">
            The prices did not load. {loadError}
          </div>
        )}
        {error !== null && (
          <div className="banner" role="alert">
            {error}
          </div>
        )}

        <div className={`console ${token !== null ? "with-selection" : ""}`}>
          <section className="deck list-deck">
            <div className="card-head">
              <div>
                <span className="eyebrow">{wallet !== null ? "Your tokens" : "Tokens"}</span>
                <p className="fineprint">
                The test tokens are worth zero. Five prices are live; DEMO is simulated.
              </p>
              </div>
              {wallet !== null && (
                <button
                  type="button"
                  className="text-link"
                  disabled={busy !== null}
                  onClick={() => void faucet()}
                >
                  {busy === "faucet" ? "Adding..." : "Get test tokens"}
                </button>
              )}
            </div>
            <div className="token-list" aria-busy={state === null}>
              {state === null
                ? KNOWN_TOKENS.map((entry) => (
                    <TokenPlaceholder key={entry.symbol} symbol={entry.symbol} name={entry.name} />
                  ))
                : state.tokens.map((entry) => (
                    <TokenRow
                      key={entry.symbol}
                      token={entry}
                      selected={entry.symbol === selected}
                      showBalance={wallet !== null}
                      onSelect={() => select(entry.symbol)}
                    />
                  ))}
            </div>
            <details className="how">
              <summary>How it works</summary>
              <ol>
                <li>Connect a wallet.</li>
                <li>Pick a token and the amount you want to sell.</li>
                <li>The monitor sells it when the price reaches your sell price.</li>
              </ol>
            </details>
          </section>

          <section className="detail">
            {token !== null && state !== null ? (
              <>
                <button type="button" className="back" onClick={() => select(null)}>
                  Back to tokens
                </button>
                <div className="page-head detail-head">
                  <div className="head-copy">
                    <h1>{token.symbol}</h1>
                    <p>{token.demo ? "Demo token, simulated price" : token.name}</p>
                  </div>
                  <div className="price-block">
                    <div className="price">{priceText(token.priceUsd)}</div>
                    <div className="detail-change">{moveText(token.change24h)}</div>
                  </div>
                </div>

                <MarketChart token={token} tokens={state.tokens} onSelect={select} apiBase={apiBase} />
                <OrderCard
                  token={token}
                  wallet={wallet}
                  busy={busy}
                  amount={amount}
                  onAmount={setAmount}
                  onMax={() => setAmount(fullToken(token.maxTokens))}
                  onSet={() => void setOrder()}
                  onCancel={() => void cancel()}
                  onClose={() => void close()}
                  confirmCancel={confirmCancel}
                  setConfirmCancel={setConfirmCancel}
                  rules={rules}
                />
                <Monitor token={token} keeper={state.keeper} />
                <Receipt token={token} />
                <Activity token={token} />
                <DevnetTools
                  token={token}
                  wallet={wallet}
                  busy={busy}
                  devnet={state.cluster === "devnet"}
                  onTest={() => void testExit()}
                  onDemo={() => void demoOrder()}
                  onDrop={() => void movePrice("drop")}
                  onReset={() => void movePrice("reset")}
                />
                <Details token={token} program={state.program} />
              </>
            ) : (
              <div className="deck intro">
                <div className="eyebrow">Stop order</div>
                <h2 className="intro-title">
                  {wallet !== null ? "Pick a token." : "Connect a wallet."}
                </h2>
                <p className="hint">
                  {wallet !== null
                    ? "Pick a token on the left to see its price and set a stop order. You keep the token until it sells."
                    : "Connect a wallet to set a stop order. You keep the token until it sells, and you can cancel anytime."}
                </p>
                {wallet === null && (
                  <div>
                    <WalletButton variant="intro" />
                  </div>
                )}

              </div>
            )}
          </section>
        </div>

        <footer className="footer">
          <span>{state?.attribution ?? "Data by Coingecko API"}</span>
        </footer>
      </main>
    </div>
  );
}
