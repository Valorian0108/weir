import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RECEIPT_PATH = join(process.cwd(), "data", "guard-receipts.json");
const KEEPER_PATH = join(process.cwd(), "data", "guard-keeper.json");
const ACTIVITY_PATH = join(process.cwd(), "data", "guard-activity.json");

export interface ActivityEntry {
  at: string;
  text: string;
}

interface ActivityFile {
  activity: Record<string, ActivityEntry[]>;
}

export interface StoredReceipt {
  owner: string;
  mint: string;
  amountIn: string;
  amountOut: string;
  price: string;
  triggerPrice?: string;
  exponent: number;
  publishTime: string;
  timestamp: string;
  signature: string;
  slot: number;
}

interface ReceiptFile {
  receipts: StoredReceipt[];
}

export interface KeeperTokenStatus {
  lastTick: string | null;
  lastSignal: string | null;
}

export interface KeeperStatus {
  online: boolean;
  lastTick: string | null;
  tokens: Record<string, KeeperTokenStatus>;
  orders: Record<string, { watch: { high: number; depthHigh: number } }>;
}

function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) {
    return fallback;
  }
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export function readStoredReceipt(owner: string, mint: string): StoredReceipt | null {
  const file = readJson<ReceiptFile>(RECEIPT_PATH, { receipts: [] });
  return file.receipts.find((entry) => entry.owner === owner && entry.mint === mint) ?? null;
}

export function writeStoredReceipt(receipt: StoredReceipt): void {
  const file = readJson<ReceiptFile>(RECEIPT_PATH, { receipts: [] });
  const receipts = file.receipts.filter(
    (entry) => !(entry.owner === receipt.owner && entry.mint === receipt.mint),
  );
  receipts.push(receipt);
  writeFileSync(RECEIPT_PATH, `${JSON.stringify({ receipts }, null, 2)}\n`);
}

export function readKeeperStatus(): KeeperStatus {
  const file = readJson<{
    lastTick?: string;
    tokens?: Record<string, KeeperTokenStatus>;
    orders?: Record<string, { watch: { high: number; depthHigh: number } }>;
  }>(KEEPER_PATH, {});
  const lastTick = file.lastTick ?? null;
  const online =
    lastTick !== null && Date.now() - Date.parse(lastTick) < 90_000;
  return {
    online,
    lastTick,
    tokens: file.tokens ?? {},
    orders: file.orders ?? {},
  };
}

export function readActivity(mint: string): ActivityEntry[] {
  const file = readJson<ActivityFile>(ACTIVITY_PATH, { activity: {} });
  return (file.activity[mint] ?? []).slice(-30);
}

export function appendActivity(mint: string, text: string): void {
  const file = readJson<ActivityFile>(ACTIVITY_PATH, { activity: {} });
  const list = file.activity[mint] ?? [];
  list.push({ at: new Date().toISOString(), text });
  file.activity[mint] = list.slice(-40);
  writeFileSync(ACTIVITY_PATH, `${JSON.stringify(file, null, 2)}\n`);
}