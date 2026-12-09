import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { ActivityEntry, KeeperTokenStatus, StoredReceipt } from "../guard/store.ts";

const RECEIPT_PATH = join(process.cwd(), "data", "weir-receipts.json");
const ACTIVITY_PATH = join(process.cwd(), "data", "weir-activity.json");
const KEEPER_PATH = join(process.cwd(), "data", "weir-keeper.json");

interface ActivityFile {
  activity: Record<string, ActivityEntry[]>;
}

interface ReceiptFile {
  receipts: StoredReceipt[];
}

interface KeeperFile {
  at?: string;
  tokens?: Record<string, { at?: string }>;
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

export function readWeirReceipt(owner: string, mint: string): StoredReceipt | null {
  const file = readJson<ReceiptFile>(RECEIPT_PATH, { receipts: [] });
  return file.receipts.find((entry) => entry.owner === owner && entry.mint === mint) ?? null;
}

export function writeWeirReceipt(receipt: StoredReceipt): void {
  const file = readJson<ReceiptFile>(RECEIPT_PATH, { receipts: [] });
  const receipts = file.receipts.filter(
    (entry) => !(entry.owner === receipt.owner && entry.mint === receipt.mint),
  );
  receipts.push(receipt);
  writeFileSync(RECEIPT_PATH, `${JSON.stringify({ receipts }, null, 2)}\n`);
}

export function readWeirActivity(mint: string): ActivityEntry[] {
  const file = readJson<ActivityFile>(ACTIVITY_PATH, { activity: {} });
  return (file.activity[mint] ?? []).slice(-30);
}

export function appendWeirActivity(mint: string, text: string): void {
  const file = readJson<ActivityFile>(ACTIVITY_PATH, { activity: {} });
  const list = file.activity[mint] ?? [];
  list.push({ at: new Date().toISOString(), text });
  file.activity[mint] = list.slice(-40);
  writeFileSync(ACTIVITY_PATH, `${JSON.stringify(file, null, 2)}\n`);
}

export function readWeirKeeperStatus(): {
  online: boolean;
  lastTick: string | null;
  tokens: Record<string, KeeperTokenStatus>;
} {
  const file = readJson<KeeperFile>(KEEPER_PATH, {});
  const lastTick = file.at ?? null;
  const online = lastTick !== null && Date.now() - Date.parse(lastTick) < 90_000;
  const tokens: Record<string, KeeperTokenStatus> = {};
  for (const [mint, value] of Object.entries(file.tokens ?? {})) {
    tokens[mint] = { lastTick: file.at ?? null, lastSignal: value.at ?? null };
  }
  return { online, lastTick, tokens };
}