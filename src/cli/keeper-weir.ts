import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { PublicKey } from "@solana/web3.js";

import { decodeMandate, type MandateAccount } from "../weir-chain/accounts.ts";
import { WeirClient } from "../weir-chain/client.ts";
import { loadWeirDevnetFile, type WeirDevnetToken } from "../weir-chain/devnet.ts";
import { ACCOUNT_SIZE, PROGRAM_ID } from "../weir-chain/program.ts";
import { mandatePda } from "../weir-chain/pdas.ts";
import { usdcOut } from "../guard-chain/math.ts";
import { loadKeypair } from "./env.ts";
import { assertDevnet, connection } from "../server/config.ts";
import { getMarketFor } from "../server/guard/market.ts";
import { advanceDemo, resetDemo } from "../server/guard/demo.ts";
import { sendAlert } from "../server/weir/alerts.ts";
import { readManualPrice, clearManualPrice } from "../server/weir/manual.ts";
import { WEIR_PRICE_DECIMALS, WEIR_USDC_DECIMALS } from "../server/weir/config.ts";
import { appendWeirActivity, writeWeirReceipt } from "../server/weir/store.ts";

const STATE_PATH = join(process.cwd(), "data", "weir-keeper.json");
const POLL_MS = 30_000;
const SYNC_BATCH = 8;
const PRICE_DECIMALS = 9;
const USDC_DECIMALS = 6;

interface KeeperToken {
  symbol: string;
  mint: string;
  route: "testPool" | "jupiter";
  primary: "pyth" | "dex" | "scripted";
  tokenDecimals: number;
  minSamples: number;
  poolUsdc: string;
}

interface KeeperOrderState {
  mint: string;
  owner: string;
  status: string;
  belowCount: number;
  depthBelowCount: number;
  lastAction: string | null;
  lastActionAt: string | null;
}

interface KeeperStateFile {
  at: string | null;
  program: string;
  tokens: Record<
    string,
    {
      symbol: string;
      priceUsd: string;
      twapUsd: string;
      depthUsd: string;
      twapValid: boolean;
      at: string;
    }
  >;
  orders: Record<string, KeeperOrderState>;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const alertTimes = new Map<string, number>();

function alertOnce(key: string, message: string, windowMs = 300_000): void {
  const now = Date.now();
  if (now - (alertTimes.get(key) ?? 0) < windowMs) return;
  alertTimes.set(key, now);
  void sendAlert(message);
}

function emptyState(): KeeperStateFile {
  return { at: null, program: PROGRAM_ID.toBase58(), tokens: {}, orders: {} };
}

function loadState(): KeeperStateFile {
  if (!existsSync(STATE_PATH)) {
    return emptyState();
  }
  try {
    const parsed = JSON.parse(readFileSync(STATE_PATH, "utf8")) as Partial<KeeperStateFile>;
    return {
      at: parsed.at ?? null,
      program: parsed.program ?? PROGRAM_ID.toBase58(),
      tokens: parsed.tokens ?? {},
      orders: parsed.orders ?? {},
    };
  } catch {
    return emptyState();
  }
}

function saveState(state: KeeperStateFile): void {
  mkdirSync(dirname(STATE_PATH), { recursive: true });
  writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`);
}

function tokenMap(file: ReturnType<typeof loadWeirDevnetFile>): Map<string, WeirDevnetToken> {
  return new Map(file.tokens.map((token) => [token.mint, token]));
}

async function observeToken(
  client: WeirClient,
  token: WeirDevnetToken,
  info: KeeperToken,
  advanceDemoNow: boolean,
): Promise<{ priceUsd: bigint; depthUsd: bigint; twapUsd: bigint; twapValid: boolean }> {
  const mint = new PublicKey(token.mint);
  let priceUsd = 0n;
  let depthUsd = 0n;
  if (info.primary === "scripted") {
    const manual = readManualPrice(token.mint);
    if (manual !== null) {
      priceUsd = manual;
    } else {
      if (token.demo === true && advanceDemoNow) {
        advanceDemo(new Date().toISOString());
      }
      const market = await getMarketFor(token);
      priceUsd = BigInt(Math.round(market.priceUsd * 1_000_000_000));
    }
    const balance = await client.connection
      .getTokenAccountBalance(new PublicKey(token.poolUsdc), "confirmed")
      .catch(() => null);
    const poolUsdc = balance === null ? 0n : BigInt(balance.value.amount);
    depthUsd = poolUsdc * 1_000n;
    if (info.minSamples > 1) {
      await client.observePriceBatch(mint, priceUsd, depthUsd, info.minSamples);
    } else {
      await client.observePrice(mint, priceUsd, depthUsd);
    }
  } else {
    await client.observePrice(mint, 0n, 0n);
  }
  const history = await client.fetchHistory(mint);
  return {
    priceUsd: history.spotUsd,
    depthUsd: history.depthUsd,
    twapUsd: history.twapUsd,
    twapValid: history.twapValid,
  };
}

async function scanOrders(client: WeirClient): Promise<Map<string, MandateAccount[]>> {
  const accounts = await client.connection.getProgramAccounts(PROGRAM_ID, {
    filters: [{ dataSize: ACCOUNT_SIZE.mandate }],
    commitment: "confirmed",
  });
  const byMint = new Map<string, MandateAccount[]>();
  for (const { account } of accounts) {
    try {
      const mandate = decodeMandate(account.data);
      if (mandate.status !== "active") {
        continue;
      }
      const mint = mandate.tokenMint.toBase58();
      const list = byMint.get(mint) ?? [];
      list.push(mandate);
      byMint.set(mint, list);
    } catch {
      // A program account that is not a mandate is skipped.
    }
  }
  return byMint;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

async function executeOrder(
  client: WeirClient,
  token: WeirDevnetToken,
  info: KeeperToken,
  mandate: MandateAccount,
): Promise<string | null> {
  const mint = new PublicKey(token.mint);
  const owner = mandate.owner;
  const now = Math.floor(Date.now() / 1_000);
  if (now > Number(mandate.expiry)) {
    return null;
  }

  let trigger = -1;
  if (mandate.belowCount >= 2 && mandate.sellPriceUsd > 0n) {
    trigger = 0;
  } else if (mandate.depthBelowCount >= 2 && mandate.highDepthUsd > 0n) {
    trigger = 1;
  }
  if (trigger < 0) {
    return null;
  }

  if (info.route === "jupiter") {
    const result = await client.executeJupiterExit({
      mint,
      owner,
      ownerToken: mandate.ownerToken,
      destination: mandate.destination,
      mandateId: mandate.mandateId,
      trigger,
    });
    return result.signature;
  }

  // The test pool is a devnet simulation. Quote it at the stop price, not the
  // live price, so a gap below the stop does not trip the holder's floor.
  const quote = usdcOut(
    mandate.amount,
    mandate.sellPriceUsd,
    -PRICE_DECIMALS,
    info.tokenDecimals,
    USDC_DECIMALS,
  );
  return client.executeTestPoolExit({
    mint,
    owner,
    ownerToken: mandate.ownerToken,
    destination: mandate.destination,
    mandateId: mandate.mandateId,
    quotedUsdcOut: quote,
    trigger,
  });
}

async function tick(
  client: WeirClient,
  state: KeeperStateFile,
  tokens: Map<string, WeirDevnetToken>,
): Promise<void> {
  const now = new Date().toISOString();
  const orderGroups = await scanOrders(client);
  for (const token of tokens.values()) {
    if ((orderGroups.get(token.mint)?.length ?? 0) === 0) {
      clearManualPrice(token.mint);
      if (token.demo === true) {
        resetDemo(now);
      }
    }
  }
  const activeMints = new Set([...orderGroups.keys(), ...tokens.keys()]);

  for (const mint of activeMints) {
    const token = tokens.get(mint);
    if (token === undefined) {
      continue;
    }
    try {
      const tokenConfig = await client.fetchTokenConfig(new PublicKey(mint));
      const info: KeeperToken = {
        symbol: token.symbol,
        mint,
        route: tokenConfig.route,
        primary: tokenConfig.primary,
        tokenDecimals: tokenConfig.tokenDecimals,
        minSamples: tokenConfig.minSamples,
        poolUsdc: token.poolUsdc,
      };
      const reading = await observeToken(
        client,
        token,
        info,
        token.demo === true && (orderGroups.get(mint)?.length ?? 0) > 0,
      );
      state.tokens[mint] = {
        symbol: token.symbol,
        priceUsd: reading.priceUsd.toString(),
        twapUsd: reading.twapUsd.toString(),
        depthUsd: reading.depthUsd.toString(),
        twapValid: reading.twapValid,
        at: now,
      };

      const mandates = orderGroups.get(mint) ?? [];
      if (mandates.length === 0) {
        continue;
      }
      for (const batch of chunk(mandates, SYNC_BATCH)) {
        await client.syncMandates(
          new PublicKey(mint),
          batch.map((mandate) => mandatePda(mandate.owner, mandate.tokenMint)[0]),
        );
      }

      for (const scanned of mandates) {
        const key = `${scanned.owner.toBase58()}:${mint}`;
        let current: MandateAccount;
        try {
          current = await client.fetchMandate(scanned.owner, new PublicKey(mint));
        } catch (error) {
          console.log(`order ${key} read failed: ${messageOf(error)}`);
          continue;
        }
        const previous = state.orders[key];
        state.orders[key] = {
          mint,
          owner: scanned.owner.toBase58(),
          status: current.status,
          belowCount: current.belowCount,
          depthBelowCount: current.depthBelowCount,
          lastAction: previous?.lastAction ?? null,
          lastActionAt: previous?.lastActionAt ?? null,
        };
        if (current.status !== "active") {
          continue;
        }
        try {
          const signature = await executeOrder(client, token, info, current);
          if (signature !== null) {
            state.orders[key] = {
              ...state.orders[key],
              status: "exited",
              lastAction: signature,
              lastActionAt: now,
            };
            console.log(`sold ${token.symbol} for ${current.owner.toBase58()} in ${signature}`);
            void sendAlert(`sold ${token.symbol} for ${current.owner.toBase58()} in ${signature}`);
            try {
              const receipt = await client.getReceipt(signature);
              const sold = Number(receipt.receipt.amountIn) / 10 ** WEIR_USDC_DECIMALS;
              const usdc = Number(receipt.receipt.netUsdc) / 10 ** WEIR_USDC_DECIMALS;
              const exitPrice = Number(receipt.receipt.twapUsd) / 10 ** WEIR_PRICE_DECIMALS;
              writeWeirReceipt({
                owner: current.owner.toBase58(),
                mint,
                amountIn: receipt.receipt.amountIn.toString(),
                amountOut: receipt.receipt.netUsdc.toString(),
                price: receipt.receipt.twapUsd.toString(),
                triggerPrice: current.sellPriceUsd.toString(),
                exponent: -WEIR_PRICE_DECIMALS,
                publishTime: receipt.receipt.timestamp.toString(),
                timestamp: receipt.receipt.timestamp.toString(),
                signature,
                slot: receipt.slot,
              });
              appendWeirActivity(
                mint,
                `Sold ${sold.toLocaleString("en-US")} ${token.symbol} for ${usdc.toFixed(2)} USDC at $${exitPrice}.`,
              );
            } catch (error) {
              console.log(`receipt ${signature} failed: ${messageOf(error)}`);
            }
          }
        } catch (error) {
          console.log(`sale ${token.symbol} ${key} failed: ${messageOf(error)}`);
          alertOnce(`sale:${key}`, `sale ${token.symbol} ${key} failed: ${messageOf(error)}`, 600_000);
          state.orders[key] = {
            ...state.orders[key],
            lastAction: `failed: ${messageOf(error)}`,
            lastActionAt: now,
          };
        }
      }
    } catch (error) {
      console.log(`token ${token.symbol} tick failed: ${messageOf(error)}`);
      alertOnce(`token:${token.symbol}`, `${token.symbol} tick failed: ${messageOf(error)}`);
    }
  }

  state.at = now;
  saveState(state);
}

async function main(): Promise<void> {
  assertDevnet();
  const keeper = loadKeypair();
  const client = new WeirClient(connection(), keeper);
  const file = loadWeirDevnetFile();
  const tokens = tokenMap(file);
  const state = loadState();
  const once = process.argv.includes("--once");
  console.log(`weir keeper started as ${keeper.publicKey.toBase58()} with ${tokens.size} tokens`);
  alertOnce("start", `keeper started as ${keeper.publicKey.toBase58()}`, 600_000);

  do {
    try {
      await tick(client, state, tokens);
    } catch (error) {
      console.log(`keeper tick failed: ${messageOf(error)}`);
      alertOnce("tick", `keeper tick failed: ${messageOf(error)}`);
    }
    if (once) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  } while (true);
}

main().catch((error: unknown) => {
  console.error(`weir keeper failed: ${messageOf(error)}`);
  process.exitCode = 1;
});


