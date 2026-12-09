import { PublicKey } from "@solana/web3.js";

import { decodeMandate, type ConfigAccount, type MandateAccount } from "../chain/accounts.ts";
import { VaultClient } from "../chain/client.ts";
import { OnChainExecutor, toMandateView } from "../chain/executor.ts";
import { configPda, mandatePda } from "../chain/pdas.ts";
import { loadWallet } from "../chain/wallet.ts";
import type { MarketSnapshot } from "../domain/types.ts";
import { Keeper } from "../keeper/loop.ts";
import { assertDevnet, connection, readConfig } from "../server/config.ts";
import { latestSnapshot, mandateEnvelope } from "../server/signal.ts";
import {
  appendKeeperLog,
  markKeeperTick,
  readMandates,
  saveReceipt,
} from "../server/store.ts";

const POLL_MS = 30_000;

interface SampleHolder {
  snapshot: MarketSnapshot | null;
}

interface Instance {
  keeper: Keeper;
  lastSample: string | null;
  holder: SampleHolder;
}

const instances = new Map<string, Instance>();
const missing = new Set<string>();

function buildKeeper(
  wallet: string,
  config: ConfigAccount,
  mandate: MandateAccount,
  mandateAddress: PublicKey,
  client: VaultClient,
  holder: SampleHolder,
): Keeper {
  const executor = new OnChainExecutor(client, {
    config: configPda()[0],
    ownerToken: mandate.ownerToken,
    destination: mandate.destination,
    poolToken: config.poolToken,
    poolUsdc: config.poolUsdc,
  });

  return new Keeper({
    envelope: mandateEnvelope(mandate),
    mandate: toMandateView(mandateAddress.toBase58(), mandate, config),
    data: {
      snapshot: async () => {
        if (holder.snapshot === null) {
          throw new Error("no market sample");
        }
        return holder.snapshot;
      },
    },
    executor: {
      execute: async (request) => {
        const beforeToken = await client.connection.getTokenAccountBalance(
          mandate.ownerToken,
          "confirmed",
        );
        const beforeUsdc = await client.connection.getTokenAccountBalance(
          mandate.destination,
          "confirmed",
        );
        const result = await executor.execute(request);
        const afterToken = await client.connection.getTokenAccountBalance(
          mandate.ownerToken,
          "confirmed",
        );
        const afterUsdc = await client.connection.getTokenAccountBalance(
          mandate.destination,
          "confirmed",
        );
        try {
          const { receipt, slot } = await client.getReceipt(result.signature);
          saveReceipt({
            wallet,
            signature: result.signature,
            slot,
            source: "live",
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
          });
          appendKeeperLog("info", `receipt read from slot ${slot}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          appendKeeperLog("error", `exit ${result.signature} landed, receipt read failed: ${message}`);
        }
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
  });
}

async function readConfigWithRetry(
  client: VaultClient,
  attempts = 3,
): Promise<ConfigAccount> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await readConfig(client.connection);
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function tick(client: VaultClient): Promise<void> {
  const snapshot = latestSnapshot();
  if (snapshot === null) {
    markKeeperTick();
    appendKeeperLog("warn", "no market sample; is the collector running?");
    return;
  }

  const config = await readConfigWithRetry(client);
  markKeeperTick(snapshot.fetchedAt);

  const wallets = Object.keys(readMandates());
  if (wallets.length === 0) {
    appendKeeperLog("info", "no armed mandate");
    return;
  }

  for (const wallet of wallets) {
    try {
      const owner = new PublicKey(wallet);
      const [mandateAddress] = mandatePda(owner, config.tokenMint);
      const info = await client.connection.getAccountInfo(mandateAddress, "confirmed");
      if (info === null) {
        if (!missing.has(wallet)) {
          appendKeeperLog("info", `waiting for the mandate from ${wallet}`);
          missing.add(wallet);
        }
        continue;
      }
      missing.delete(wallet);
      const mandate = decodeMandate(info.data);
      if (mandate.status !== "active") {
        if (instances.delete(wallet)) {
          appendKeeperLog(
            "info",
            `mandate ${mandateAddress.toBase58()} is ${mandate.status}; keeper stopped`,
          );
        }
        continue;
      }

      let instance = instances.get(wallet);
      if (!instance) {
        const holder: SampleHolder = { snapshot: null };
        instance = {
          keeper: buildKeeper(wallet, config, mandate, mandateAddress, client, holder),
          lastSample: null,
          holder,
        };
        instances.set(wallet, instance);
        appendKeeperLog("info", `watching ${wallet} with a ${mandate.stopBps / 100}% stop`);
      }

      if (snapshot.fetchedAt === instance.lastSample) {
        continue;
      }
      instance.lastSample = snapshot.fetchedAt;
      instance.holder.snapshot = snapshot;
      await instance.keeper.tick();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendKeeperLog("error", `keeper error for ${wallet}: ${message}`);
    }
  }
}

async function main(): Promise<void> {
  assertDevnet();
  const keeper = loadWallet();
  const client = new VaultClient(connection(), keeper);
  const once = process.argv.includes("--once");
  appendKeeperLog("info", `keeper started as ${keeper.publicKey.toBase58()}`);
  do {
    try {
      await tick(client);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendKeeperLog("error", `keeper tick failed: ${message}`);
    }
    if (once) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  } while (true);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exitCode = 1;
});