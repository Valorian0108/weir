import { formatDateTime, formatUnits, shortKey } from "../lib/format";
import type { ConfigView, ReceiptView } from "../lib/types";
import { Chip } from "./ui";

export function ReceiptCard({
  receipt,
  config,
}: {
  receipt: ReceiptView;
  config: ConfigView;
}) {
  return (
    <section className="card receipt-card">
      <div className="card-head">
        <span className="eyebrow">Exit receipt</span>
        <Chip tone={receipt.source === "live" ? "green" : "amber"}>
          {receipt.source === "live" ? "Live signal" : "Rehearsal"}
        </Chip>
      </div>

      <div className="receipt-grid">
        <div className="receipt-item">
          <div className="stat-label">Sold</div>
          <div className="receipt-number">
            {formatUnits(receipt.amountIn, config.tokenDecimals)}
            <span className="receipt-unit">VLT</span>
          </div>
        </div>
        <div className="receipt-item">
          <div className="stat-label">Received</div>
          <div className="receipt-number text-green">
            {formatUnits(receipt.amountOut, config.usdcDecimals)}
            <span className="receipt-unit">USDC</span>
          </div>
        </div>
        <div className="receipt-item">
          <div className="stat-label">Minimum</div>
          <div className="receipt-number">
            {formatUnits(receipt.minOut, config.usdcDecimals)}
            <span className="receipt-unit">USDC</span>
          </div>
        </div>
        <div className="receipt-item">
          <div className="stat-label">Slot</div>
          <div className="receipt-number">{receipt.slot.toLocaleString("en-US")}</div>
        </div>
        <div className="receipt-item">
          <div className="stat-label">Event time</div>
          <div className="receipt-value">{formatDateTime(receipt.timestamp)}</div>
        </div>
        <div className="receipt-item">
          <div className="stat-label">Status</div>
          <div className="receipt-value">Exited</div>
        </div>
      </div>

      <div className="receipt-balances">
        <div className="receipt-balance">
          <span className="detail-label">VLT balance</span>
          <span className="mono">
            {formatUnits(receipt.balances.tokenBefore, config.tokenDecimals)} to{" "}
            {formatUnits(receipt.balances.tokenAfter, config.tokenDecimals)}
          </span>
        </div>
        <div className="receipt-balance">
          <span className="detail-label">USDC balance</span>
          <span className="mono">
            {formatUnits(receipt.balances.usdcBefore, config.usdcDecimals)} to{" "}
            {formatUnits(receipt.balances.usdcAfter, config.usdcDecimals)}
          </span>
        </div>
      </div>

      <p className="receipt-note">Read from the program's ExitExecuted event.</p>
      {receipt.source === "rehearsal" && (
        <p className="fineprint">
          The drop was scripted. The devnet execution and the receipt are real.
        </p>
      )}

      <div className="receipt-links">
        <a
          href={`https://explorer.solana.com/tx/${receipt.signature}?cluster=devnet`}
          target="_blank"
          rel="noreferrer"
        >
          Transaction {shortKey(receipt.signature)}
        </a>
        <a
          href={`https://explorer.solana.com/address/${receipt.mandate}?cluster=devnet`}
          target="_blank"
          rel="noreferrer"
        >
          Mandate {shortKey(receipt.mandate)}
        </a>
      </div>
    </section>
  );
}