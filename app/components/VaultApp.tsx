"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { Transaction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { useCallback, useEffect, useState } from "react";

import { ago, formatPrice, shortKey } from "../lib/format";
import type { VaultState } from "../lib/types";
import { KeeperCard } from "./KeeperCard";
import { MandateCard } from "./MandateCard";
import { ReceiptCard } from "./ReceiptCard";
import { SignalCard } from "./SignalCard";
import { Chip } from "./ui";

const POLL_MS = 10_000;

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

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function StatusBand({
  state,
  readOnly,
}: {
  state: VaultState | null;
  readOnly: boolean;
}) {
  const mandate = state?.mandate ?? null;
  const keeper = state?.keeper ?? null;
  const signal = state?.signal ?? null;

  let title = "A stop-loss you can revoke.";
  let sub =
    "Connect a devnet wallet to arm a mandate. The WIF signal on the right is live.";

  if (readOnly) {
    title = "Viewing a mandate.";
    sub = "Read-only. Connect the owner wallet to act.";
  } else if (mandate?.status === "active") {
    title = "Watching WIF.";
    sub =
      "The keeper checks every 30 seconds. Two checks confirm a breach. You can revoke at any time.";
  } else if (mandate?.status === "exited") {
    title = "Exited.";
    sub = "The mandate sold the approved VLT for USDC. The receipt is below.";
  } else if (mandate?.status === "revoked") {
    title = "Revoked.";
    sub = "The mandate is closed and the delegate is removed.";
  } else if (state?.account) {
    title = "Ready to arm.";
    sub =
      "Set the amount and the rule. You keep the VLT until the keeper exits.";
  }

  return (
    <div className="status-band">
      <div>
        <h1 className="status-title">{title}</h1>
        <p className="status-sub">{sub}</p>
      </div>
      <div className="status-meta">
        {mandate?.status === "active" ? (
          <>
            <span>{keeper?.online ? "Keeper online" : "Keeper offline"}</span>
            <span>last check {ago(keeper?.lastTick ?? null)}</span>
          </>
        ) : signal ? (
          <>
            <span>WIF {formatPrice(signal.priceUsd)}</span>
            <span>sample {ago(signal.lastSampleAt)}</span>
          </>
        ) : (
          <>
            <span>WIF signal</span>
            <span>waiting for a sample</span>
          </>
        )}
      </div>
    </div>
  );
}

export function VaultApp() {
  const { connection } = useConnection();
  const { publicKey, signTransaction } = useWallet();

  const [viewWallet, setViewWallet] = useState<string | null>(null);
  const [state, setState] = useState<VaultState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [amount, setAmount] = useState("5000");
  const [stopPercent, setStopPercent] = useState("20");
  const [liquidityPercent, setLiquidityPercent] = useState("30");
  const [slippagePercent, setSlippagePercent] = useState("5");
  const [expiryDays, setExpiryDays] = useState("7");
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("wallet");
    if (value !== null && value.length > 0) {
      setViewWallet(value);
    }
  }, []);

  const connected = publicKey?.toBase58() ?? null;
  const activeWallet = connected ?? viewWallet;
  const readOnly = connected === null && viewWallet !== null;

  const refresh = useCallback(async () => {
    try {
      const query = activeWallet
        ? `?wallet=${encodeURIComponent(activeWallet)}`
        : "";
      const response = await fetch(`/api/state${query}`, { cache: "no-store" });
      const data = (await response.json()) as VaultState & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "state request failed");
      }
      setState(data);
      setLoadError(null);
    } catch (error) {
      setLoadError(messageOf(error));
    }
  }, [activeWallet]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const requireWallet = useCallback((): string => {
    if (publicKey === null) {
      throw new Error("connect a wallet first");
    }
    return publicKey.toBase58();
  }, [publicKey]);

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

  const arm = async (): Promise<void> => {
    setActionError(null);
    setConfirmRevoke(false);
    setBusy("arm");
    try {
      const prepared = await post<{ transaction: string }>("/api/mandate/prepare", {
        wallet: requireWallet(),
        amount,
        stopBps: Math.round(Number(stopPercent) * 100),
        liquidityDropBps: Math.round(Number(liquidityPercent) * 100),
        slippageBps: Math.round(Number(slippagePercent) * 100),
        expiryDays: Number(expiryDays),
      });
      await signAndSend(prepared.transaction);
      await refresh();
    } catch (error) {
      setActionError(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const fund = async (): Promise<void> => {
    setActionError(null);
    setBusy("faucet");
    try {
      await post("/api/faucet", { wallet: requireWallet() });
      await refresh();
    } catch (error) {
      setActionError(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const rehearse = async (): Promise<void> => {
    setActionError(null);
    setBusy("rehearse");
    try {
      await post("/api/rehearse", { wallet: requireWallet() });
      await refresh();
    } catch (error) {
      setActionError(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (): Promise<void> => {
    setActionError(null);
    setBusy("revoke");
    try {
      const prepared = await post<{ transaction: string }>("/api/mandate/revoke", {
        wallet: requireWallet(),
      });
      await signAndSend(prepared.transaction);
      setConfirmRevoke(false);
      await refresh();
    } catch (error) {
      setActionError(messageOf(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">Vault</div>
        <div className="topbar-right">
          <span className="network">
            <span className="network-dot" aria-hidden="true" />
            Devnet
          </span>
          <WalletMultiButton className="wallet-button" />
        </div>
      </header>

      <main className="main">
        <StatusBand state={state} readOnly={readOnly} />

        {loadError !== null && (
          <div className="banner" role="alert">
            <strong>State refresh failed.</strong> {loadError}
          </div>
        )}

        <div className="grid">
          {state === null ? (
            <section className="card">
              <div className="card-head">
                <span className="eyebrow">Your mandate</span>
                <Chip tone="gray">Loading</Chip>
              </div>
              <p className="hint">Reading the devnet config and the chain.</p>
            </section>
          ) : (
            <MandateCard
              state={state}
              readOnly={readOnly}
              amount={amount}
              onAmount={setAmount}
              stopPercent={stopPercent}
              onStop={setStopPercent}
              liquidityPercent={liquidityPercent}
              onLiquidity={setLiquidityPercent}
              slippagePercent={slippagePercent}
              onSlippage={setSlippagePercent}
              expiryDays={expiryDays}
              onExpiry={setExpiryDays}
              busy={busy}
              error={actionError}
              confirmRevoke={confirmRevoke}
              onArm={() => void arm()}
              onFund={() => void fund()}
              onRehearse={() => void rehearse()}
              onRevoke={() => setConfirmRevoke(true)}
              onCancelRevoke={() => setConfirmRevoke(false)}
              onConfirmRevoke={() => void revoke()}
            />
          )}

          <SignalCard
            signal={state?.signal ?? null}
            error={state?.signalError ?? (state === null ? loadError : null)}
          />
        </div>

        {state !== null && state.keeper.receipt !== null && (
          <ReceiptCard receipt={state.keeper.receipt} config={state.config} />
        )}

        {state !== null && <KeeperCard keeper={state.keeper} />}

        <footer className="footer">
          <span>{state?.signal?.attribution ?? "Data by Coingecko API"}</span>
          {state !== null && (
            <a
              href={`https://explorer.solana.com/address/${state.program}?cluster=devnet`}
              target="_blank"
              rel="noreferrer"
            >
              Program {shortKey(state.program)}
            </a>
          )}
        </footer>
      </main>
    </div>
  );
}