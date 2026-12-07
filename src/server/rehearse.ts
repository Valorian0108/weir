import { PublicKey } from "@solana/web3.js";

import { decodeMandate } from "../chain/accounts.ts";
import { VaultClient } from "../chain/client.ts";
import { OnChainExecutor, toMandateView } from "../chain/executor.ts";
import { mandatePda, configPda } from "../chain/pdas.ts";
import { loadWallet } from "../chain/wallet.ts";
import type { MarketSnapshot, PoolSnapshot } from "../domain/types.ts";
import { Keeper } from "../keeper/loop.ts";
import { assertDevnet, connection, readConfig } from "./config.ts";
import { mandateEnvelope } from "./signal.ts";
import { appendKeeperLog, saveReceipt, type ReceiptView } from "./store.ts";

function scriptedSnapshots(stopBps: number): MarketSnapshot[] {
  const stopPercent = stopBps / 100;
  const low = Math.max(0.05, 1 - (stopPercent + 10) / 100);
  const start = Date.now();
  const pools: PoolSnapshot[] = [
    {
      address: "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKkirfPm5eyMx",
      name: "$WIF / SOL",
      reserveUsd: 1_000_000,
      priceUsd: 1,
      fetchedAt: new Date(start).toISOString(),
    },
    {
      address: "D6NdKrKNQPmRZCCnG1GqXtF7MMoHB7qR6GU5TkG59Qz1",
      name: "$WIF / SOL",
      reserveUsd: 1_000_000,
      priceUsd: 1,
      fetchedAt: new Date(start).toISOString(),
    },
  ];
  return [1, low, low].map((price, index) => {
    const at = new Date(start + index * 1_000).toISOString();
    return {
      tokenMint: "rehearsal",
      priceUsd: price,
      executablePriceUsd: price,
      pools: pools.map((pool) => ({ ...pool, priceUsd: price, fetchedAt: at })),
      fetchedAt: at,
    };
  });
}

export async function rehearse(wallet: string): Promise<ReceiptView> {
  assertDevnet();
  const conn = connection();
  const keeper = loadWallet();
  const config = await readConfig(conn);
  const owner = new PublicKey(wallet);
  const [mandateAddress] = mandatePda(owner, config.tokenMint);
  const info = await conn.getAccountInfo(mandateAddress, "confirmed");
  if (info === null) {
    throw new Error("this wallet has no mandate");
  }
  const mandate = decodeMandate(info.data);
  if (mandate.status !== "active") {
    throw new Error(`the mandate is ${mandate.status}; there is nothing to rehearse`);
  }
  if (!mandate.owner.equals(owner)) {
    throw new Error("the mandate belongs to another wallet");
  }

  const client = new VaultClient(conn, keeper);
  const executor = new OnChainExecutor(client, {
    config: configPda()[0],
    ownerToken: mandate.ownerToken,
    destination: mandate.destination,
    poolToken: config.poolToken,
    poolUsdc: config.poolUsdc,
  });

  const snapshots = scriptedSnapshots(mandate.stopBps);
  let index = 0;
  const data = {
    snapshot: async (): Promise<MarketSnapshot> => {
      const snapshot = snapshots[index];
      if (!snapshot) {
        throw new Error("the scripted market ran out of samples");
      }
      index += 1;
      return snapshot;
    },
  };

  let stored: ReceiptView | null = null;
  const loop = new Keeper({
    envelope: mandateEnvelope(mandate),
    mandate: toMandateView(mandateAddress.toBase58(), mandate, config),
    data,
    executor: {
      execute: async (request) => {
        const beforeToken = await conn.getTokenAccountBalance(
          mandate.ownerToken,
          "confirmed",
        );
        const beforeUsdc = await conn.getTokenAccountBalance(
          mandate.destination,
          "confirmed",
        );
        const result = await executor.execute(request);
        const afterToken = await conn.getTokenAccountBalance(
          mandate.ownerToken,
          "confirmed",
        );
        const afterUsdc = await conn.getTokenAccountBalance(
          mandate.destination,
          "confirmed",
        );
        const { receipt, slot } = await client.getReceipt(result.signature);
        stored = {
          wallet,
          signature: result.signature,
          slot,
          source: "rehearsal",
          at: new Date().toISOString(),
          mandate: receipt.mandate.toBase58(),
          owner: receipt.owner.toBase58(),
          amountIn: receipt.amountIn.toString(),
          amountOut: receipt.amountOut.toString(),
          minOut: receipt.minOut.toString(),
          timestamp: new Date(Number(receipt.timestamp) * 1000).toISOString(),
          balances: {
            tokenBefore: beforeToken.value.amount,
            tokenAfter: afterToken.value.amount,
            usdcBefore: beforeUsdc.value.amount,
            usdcAfter: afterUsdc.value.amount,
          },
        };
        saveReceipt(stored);
        return result;
      },
    },
    log: (event) => {
      if (event.message !== "watching") {
        appendKeeperLog(event.level, event.message);
      }
    },
    alert: async (message) => {
      if (!message.startsWith("Vault exit submitted:")) {
        appendKeeperLog("warn", `alert: ${message}`);
      }
    },
    maxExecutionAttempts: 1,
  });

  for (let tick = 0; tick < 4; tick += 1) {
    await loop.tick();
    if (stored !== null) {
      break;
    }
  }
  if (stored === null) {
    throw new Error("the rehearsal did not fire; check the keeper log");
  }
  return stored;
}