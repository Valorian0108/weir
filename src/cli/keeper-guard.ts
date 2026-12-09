import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Connection, PublicKey } from "@solana/web3.js";

import { decodeMandate, type MandateAccount } from "../guard-chain/accounts.ts";
import { GuardClient } from "../guard-chain/client.ts";
import type { DevnetFile } from "../guard-chain/devnet.ts";
import { ACCOUNT_SIZE, PROGRAM_ID } from "../guard-chain/program.ts";
import { observe, type GuardWatch } from "../keeper/guard.ts";
import { guardConnection, guardKeeper, readDevnet } from "../server/guard/config.ts";
import { executeTestExit } from "../server/guard/exit.ts";
import { getMarketFor } from "../server/guard/market.ts";
import { advanceDemo, resetDemo } from "../server/guard/demo.ts";
import { appendActivity } from "../server/guard/store.ts";

const STATE_PATH = join(process.cwd(), "data", "guard-keeper.json");
const POLL_MS = 30_000;
const HEARTBEAT_MS = 60_000;
const EXPONENT = -8;

interface KeeperLog {
  at: string;
  drawdown: number;
  depthDrop: number;
}

interface KeeperOrder {
  watch: GuardWatch;
  log?: KeeperLog;
}

interface KeeperStateFile {
  lastTick: string | null;
  tokens: Record<string, { lastTick: string | null; lastSignal: string | null }>;
  orders: Record<string, KeeperOrder>;
  heartbeat: Record<string, number>;
}

interface ActiveOrder {
  owner: string;
  mint: string;
  symbol: string;
  realMint: string;
  demo: boolean;
  mandate: MandateAccount;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function emptyState(): KeeperStateFile {
  return { lastTick: null, tokens: {}, orders: {}, heartbeat: {} };
}

function loadState(): KeeperStateFile {
  if (!existsSync(STATE_PATH)) {
    return emptyState();
  }
  try {
    const parsed = JSON.parse(readFileSync(STATE_PATH, "utf8")) as Partial<KeeperStateFile>;
    return {
      lastTick: parsed.lastTick ?? null,
      tokens: parsed.tokens ?? {},
      orders: parsed.orders ?? {},
      heartbeat: parsed.heartbeat ?? {},
    };
  } catch {
    return emptyState();
  }
}

function saveState(state: KeeperStateFile): void {
  writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`);
}

async function scan(conn: Connection, file: DevnetFile): Promise<ActiveOrder[] | null> {
  try {
    const accounts = await conn.getProgramAccounts(PROGRAM_ID, {
      filters: [{ dataSize: ACCOUNT_SIZE.mandate }],
      commitment: "confirmed",
    });
    const orders: ActiveOrder[] = [];
    for (const { account } of accounts) {
      try {
        const mandate = decodeMandate(account.data);
        if (mandate.status !== "active") {
          continue;
        }
        const mint = mandate.tokenMint.toBase58();
        const token = file.tokens.find((entry) => entry.mint === mint);
        if (token === undefined) {
          continue;
        }
        orders.push({
          owner: mandate.owner.toBase58(),
          mint,
          symbol: token.symbol,
          realMint: token.realMint,
          demo: token.demo === true,
          mandate,
        });
      } catch {
        // A program account that is not a mandate is skipped.
      }
    }
    return orders;
  } catch (error) {
    console.error(`order scan failed: ${messageOf(error)}`);
    return null;
  }
}

async function heartbeat(
  client: GuardClient,
  state: KeeperStateFile,
  file: DevnetFile,
): Promise<void> {
  const nowMs = Date.now();
  for (const token of file.tokens) {
    if (nowMs - (state.heartbeat[token.mint] ?? 0) < HEARTBEAT_MS) {
      continue;
    }
    try {
      const market = await getMarketFor(token);
      const price = BigInt(Math.round(market.priceUsd * 1e8));
      await client.updatePrice(
        new PublicKey(token.mint),
        price,
        EXPONENT,
        BigInt(Math.floor(nowMs / 1_000)),
      );
      state.heartbeat[token.mint] = nowMs;
    } catch (error) {
      console.error(`heartbeat ${token.symbol} failed: ${messageOf(error)}`);
    }
  }
}

async function tick(conn: Connection, client: GuardClient, state: KeeperStateFile): Promise<void> {
  const file = readDevnet();
  const now = new Date().toISOString();
  const active = await scan(conn, file);

  if (active !== null) {
    const keys = new Set<string>();
    for (const order of active) {
      const key = `${order.owner}:${order.mint}`;
      keys.add(key);
      const expiry = Number(order.mandate.expiry);
      if (Math.floor(Date.now() / 1_000) > expiry) {
        if (state.orders[key] !== undefined) {
          const day = new Date(expiry * 1_000).toISOString().slice(0, 10);
          appendActivity(order.mint, `The order ended on ${day}. It is past its expiry.`);
        }
        delete state.orders[key];
        continue;
      }

      if (order.demo) {
        advanceDemo(now);
      }
      const market = await getMarketFor(order, { fresh: true }).catch((error) => {
        console.error(`price ${order.symbol} failed: ${messageOf(error)}`);
        return null;
      });
      if (market === null) {
        continue;
      }

      const previous = state.orders[key]?.watch ?? null;
      const result = observe(
        previous,
        {
          priceUsd: market.priceUsd,
          depthUsd: market.depthUsd,
          fetchedAt: market.fetchedAt,
        },
        {
          stopPercent: order.mandate.stopBps / 100,
          liquidityPercent: order.mandate.liquidityDropBps / 100,
        },
      );
      const lastLog = state.orders[key]?.log;
      const shouldLog =
        lastLog === undefined ||
        Date.parse(now) - Date.parse(lastLog.at) >= 300_000 ||
        Math.abs(result.drawdown - lastLog.drawdown) >= 0.5 ||
        Math.abs(result.depthDrop - lastLog.depthDrop) >= 0.5;
      state.orders[key] = {
        watch: result.watch,
        log: shouldLog
          ? { at: now, drawdown: result.drawdown, depthDrop: result.depthDrop }
          : lastLog,
      };
      state.tokens[order.mint] = { lastTick: now, lastSignal: market.fetchedAt };
      if (shouldLog) {
        appendActivity(
          order.mint,
          `Monitoring ${order.symbol}: ${result.drawdown.toFixed(1)}% below the high, ${result.depthDrop.toFixed(1)}% below the depth high.`,
        );
      }

      if (result.fire) {
        appendActivity(order.mint, `The sell price was reached. Selling ${order.symbol}.`);
        try {
          const triggerUsd = result.watch.high * (1 - order.mandate.stopBps / 10_000);
          const triggerPrice = BigInt(Math.round(triggerUsd * 1e8));
          const receipt = await executeTestExit(order.owner, order.symbol, triggerPrice);
          console.log(`sold ${order.symbol} for ${order.owner} in ${receipt.signature}`);
        } catch (error) {
          appendActivity(order.mint, `The sale did not run: ${messageOf(error)}`);
          console.error(`sale ${order.symbol} failed: ${messageOf(error)}`);
        }
      }
    }

    if (!active.some((order) => order.demo)) {
      resetDemo(now);
    }

    for (const key of Object.keys(state.orders)) {
      if (!keys.has(key)) {
        delete state.orders[key];
      }
    }
  }

  await heartbeat(client, state, file);
  state.lastTick = now;
  saveState(state);
}

async function main(): Promise<void> {
  const conn = guardConnection();
  const keeper = guardKeeper();
  const client = new GuardClient(conn, keeper);
  const state = loadState();
  const once = process.argv.includes("--once");
  console.log(`monitor started as ${keeper.publicKey.toBase58()}`);

  do {
    try {
      await tick(conn, client, state);
    } catch (error) {
      console.error(`monitor tick failed: ${messageOf(error)}`);
    }
    if (once) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  } while (true);
}

main().catch((error: unknown) => {
  console.error(`monitor failed: ${messageOf(error)}`);
  process.exitCode = 1;
});