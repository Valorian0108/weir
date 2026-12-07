import {
  formatDate,
  formatDateTime,
  formatInputUnits,
  formatUnits,
  shortKey,
} from "../lib/format";
import type { MandateView, VaultState } from "../lib/types";
import { Chip } from "./ui";

export interface MandateCardProps {
  state: VaultState;
  readOnly: boolean;
  amount: string;
  onAmount: (value: string) => void;
  stopPercent: string;
  onStop: (value: string) => void;
  liquidityPercent: string;
  onLiquidity: (value: string) => void;
  slippagePercent: string;
  onSlippage: (value: string) => void;
  expiryDays: string;
  onExpiry: (value: string) => void;
  busy: string | null;
  error: string | null;
  confirmRevoke: boolean;
  onArm: () => void;
  onFund: () => void;
  onRehearse: () => void;
  onRevoke: () => void;
  onCancelRevoke: () => void;
  onConfirmRevoke: () => void;
}

function statusChip(mandate: MandateView | null) {
  if (mandate === null) {
    return <Chip tone="gray">Not armed</Chip>;
  }
  if (mandate.status === "active") {
    return <Chip tone="amber">Watching</Chip>;
  }
  if (mandate.status === "exited") {
    return <Chip tone="green">Exited</Chip>;
  }
  return <Chip tone="gray">Revoked</Chip>;
}

function RuleGrid({ mandate }: { mandate: MandateView }) {
  return (
    <div className="rule-grid">
      <div className="rule">
        <div className="rule-label">Stop</div>
        <div className="rule-value">{mandate.stopBps / 100}%</div>
        <div className="rule-note">trailing</div>
      </div>
      <div className="rule">
        <div className="rule-label">Liquidity</div>
        <div className="rule-value">{mandate.liquidityDropBps / 100}%</div>
        <div className="rule-note">drop</div>
      </div>
      <div className="rule">
        <div className="rule-label">Slippage</div>
        <div className="rule-value">{mandate.slippageBps / 100}%</div>
        <div className="rule-note">floor</div>
      </div>
      <div className="rule">
        <div className="rule-label">Expires</div>
        <div className="rule-value rule-date">{formatDate(mandate.expiresAt)}</div>
        <div className="rule-note">{formatDateTime(mandate.expiresAt).split(", ")[1]}</div>
      </div>
    </div>
  );
}

export function MandateCard(props: MandateCardProps) {
  const { state, readOnly, busy, error } = props;
  const { config, account, mandate } = state;
  const decimals = config.tokenDecimals;
  const balance = account === null ? 0n : BigInt(account.tokenBalance);
  const cap = BigInt(config.capAmount);
  const maximum = balance < cap ? balance : cap;
  const projectedExpiry =
    Number(props.expiryDays) > 0
      ? new Date(Date.now() + Number(props.expiryDays) * 86_400_000).toISOString()
      : null;

  return (
    <section className="card">
      <div className="card-head">
        <span className="eyebrow">Your mandate</span>
        {statusChip(mandate)}
      </div>

      {account === null && (
        <>
          <p className="lede">
            Vault sells the amount you approve if WIF falls too far or its pool drains.
            You keep the token until then.
          </p>
          <p className="hint">
            Connect a devnet wallet to arm a mandate. The signal on the right is live.
          </p>
          <p className="boundary">Devnet test asset. The signal is real WIF data.</p>
        </>
      )}

      {account !== null && mandate === null && readOnly && (
        <>
          <p className="lede">This wallet has no mandate.</p>
          <p className="hint">Read-only view. Connect the owner wallet to act.</p>
          <p className="boundary">Devnet test asset. The signal is real WIF data.</p>
        </>
      )}

      {account !== null && mandate === null && !readOnly && (
        <>
          {balance === 0n ? (
            <>
              <p className="lede">This wallet has no test VLT yet.</p>
              <p className="hint">
                The devnet faucet sends 5,000 test VLT and 0.05 SOL for fees. It is a test
                asset, not WIF.
              </p>
              <button
                className="button button-primary"
                onClick={props.onFund}
                disabled={busy !== null}
              >
                {busy === "faucet" ? "Funding the wallet..." : "Get 5,000 test VLT"}
              </button>
              <p className="fineprint">Devnet only. No real funds.</p>
            </>
          ) : (
            <>
              <div className="arm-amount">
                <label className="field">
                  <span className="field-label">Approve this amount</span>
                  <div className="input-row">
                    <input
                      className="input input-amount"
                      value={props.amount}
                      onChange={(event) => props.onAmount(event.target.value)}
                      inputMode="decimal"
                      aria-label="Amount to protect in VLT"
                    />
                    <span className="suffix">VLT</span>
                  </div>
                </label>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => props.onAmount(formatInputUnits(maximum, decimals))}
                >
                  Max {formatUnits(maximum, decimals)}
                </button>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Stop</span>
                  <div className="input-row">
                    <input
                      className="input"
                      value={props.stopPercent}
                      onChange={(event) => props.onStop(event.target.value)}
                      inputMode="decimal"
                      aria-label="Trailing stop percent"
                    />
                    <span className="suffix">%</span>
                  </div>
                  <span className="field-hint">from the high since arming</span>
                </label>
                <label className="field">
                  <span className="field-label">Liquidity</span>
                  <div className="input-row">
                    <input
                      className="input"
                      value={props.liquidityPercent}
                      onChange={(event) => props.onLiquidity(event.target.value)}
                      inputMode="decimal"
                      aria-label="Liquidity drop percent"
                    />
                    <span className="suffix">%</span>
                  </div>
                  <span className="field-hint">drop in the qualifying pools</span>
                </label>
                <label className="field">
                  <span className="field-label">Slippage</span>
                  <div className="input-row">
                    <input
                      className="input"
                      value={props.slippagePercent}
                      onChange={(event) => props.onSlippage(event.target.value)}
                      inputMode="decimal"
                      aria-label="Maximum slippage percent"
                    />
                    <span className="suffix">%</span>
                  </div>
                  <span className="field-hint">the floor the program enforces</span>
                </label>
                <label className="field">
                  <span className="field-label">Expiry</span>
                  <div className="input-row">
                    <input
                      className="input"
                      value={props.expiryDays}
                      onChange={(event) => props.onExpiry(event.target.value)}
                      inputMode="numeric"
                      aria-label="Expiry in days"
                    />
                    <span className="suffix">days</span>
                  </div>
                  <span className="field-hint">
                    {projectedExpiry ? formatDate(projectedExpiry) : "1 to 30 days"}
                  </span>
                </label>
              </div>

              <div className="limits">
                <p>
                  The program can move at most{" "}
                  <strong>{props.amount || "the approved amount"} VLT</strong>. It can
                  only send that VLT to the mock pool, and only send USDC back to this
                  wallet.
                </p>
                <p>
                  Cap {formatUnits(cap, decimals)} VLT.{" "}
                  {projectedExpiry ? `Expires ${formatDate(projectedExpiry)}.` : "Expiry must be 1 to 30 days."}
                </p>
              </div>

              <button
                className="button button-primary"
                onClick={props.onArm}
                disabled={busy !== null}
              >
                {busy === "arm" ? "Preparing, then waiting for your wallet..." : "Arm the mandate"}
              </button>
            </>
          )}
          <p className="boundary">Devnet test asset. The signal is real WIF data.</p>
        </>
      )}

      {mandate !== null && (
        <>
          <div className={`amount ${mandate.status === "revoked" ? "amount-muted" : ""}`}>
            {formatUnits(mandate.amount, decimals)}
            <span className="amount-unit">VLT</span>
          </div>
          <p className="lede">
            {mandate.status === "active"
              ? `The program can move up to ${formatUnits(mandate.amount, decimals)} VLT, and only to the mock pool. The USDC returns to this wallet.`
              : mandate.status === "exited"
                ? "The mandate sold the approved VLT. The USDC is in the owner's wallet."
                : "The mandate is closed and the delegate is removed."}
          </p>

          <RuleGrid mandate={mandate} />

          <div className="detail-grid">
            <div className="detail">
              <span className="detail-label">Approved to</span>
              <span className="detail-value mono">{shortKey(mandate.authority)}</span>
            </div>
            <div className="detail">
              <span className="detail-label">Created</span>
              <span className="detail-value">{formatDateTime(mandate.createdAt)}</span>
            </div>
            <div className="detail">
              <span className="detail-label">Delegate allowance</span>
              <span className="detail-value mono">
                {formatUnits(mandate.amount, decimals)} VLT
              </span>
            </div>
            <div className="detail">
              <span className="detail-label">Mandate</span>
              <span className="detail-value mono">{shortKey(mandate.address)}</span>
            </div>
          </div>

          {mandate.status === "active" && !readOnly && (
            <>
              {props.confirmRevoke ? (
                <div className="confirm">
                  <p>
                    Revoke the mandate and remove the delegate? The program will no
                    longer be able to move this VLT.
                  </p>
                  <div className="confirm-actions">
                    <button
                      className="button button-decline"
                      onClick={props.onConfirmRevoke}
                      disabled={busy !== null}
                    >
                      {busy === "revoke" ? "Revoking..." : "Yes, revoke"}
                    </button>
                    <button
                      className="button button-secondary"
                      onClick={props.onCancelRevoke}
                      disabled={busy !== null}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="actions">
                    <button
                      className="button button-secondary"
                      onClick={props.onRehearse}
                      disabled={busy !== null}
                    >
                      {busy === "rehearse" ? "Running the exit..." : "Test the exit"}
                    </button>
                    <button
                      className="text-button danger-text"
                      onClick={props.onRevoke}
                      disabled={busy !== null}
                    >
                      Revoke
                    </button>
                  </div>
                  <p className="fineprint">
                    The test runs the keeper on a scripted drop. The devnet execution is
                    real.
                  </p>
                </>
              )}
            </>
          )}

          {mandate.status === "active" && readOnly && (
            <p className="hint">
              Read-only view. Connect the owner wallet to test or revoke.
            </p>
          )}

          {mandate.status !== "active" && (
            <p className="hint">
              This devnet account cannot arm a second mandate for the same token. Use
              another wallet for a new run.
            </p>
          )}

          <p className="boundary">Devnet test asset. The signal is real WIF data.</p>
        </>
      )}

      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}