import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DATA_DIR = join(process.cwd(), "data");
const MANDATES_PATH = join(DATA_DIR, "mandates.json");
const KEEPER_PATH = join(DATA_DIR, "keeper.json");

export interface MandateRecord {
  wallet: string;
  armedAt: string;
}

export type KeeperLevel = "info" | "warn" | "error";

export interface KeeperLogEntry {
  at: string;
  level: KeeperLevel;
  message: string;
}

export interface ReceiptView {
  wallet: string;
  signature: string;
  slot: number;
  source: "rehearsal" | "live";
  at: string;
  mandate: string;
  owner: string;
  amountIn: string;
  amountOut: string;
  minOut: string;
  timestamp: string;
  balances: {
    tokenBefore: string;
    tokenAfter: string;
    usdcBefore: string;
    usdcAfter: string;
  };
}

export interface KeeperState {
  lastTick: string | null;
  lastSignalAt: string | null;
  log: KeeperLogEntry[];
  receipts: Record<string, ReceiptView>;
}

function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) {
    return fallback;
  }
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(DATA_DIR, { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

export function readMandates(): Record<string, MandateRecord> {
  return readJson<Record<string, MandateRecord>>(MANDATES_PATH, {});
}

export function registerMandate(wallet: string): void {
  const mandates = readMandates();
  if (mandates[wallet] === undefined) {
    mandates[wallet] = { wallet, armedAt: new Date().toISOString() };
    writeJson(MANDATES_PATH, mandates);
  }
}

export function readKeeper(): KeeperState {
  const state = readJson<KeeperState>(KEEPER_PATH, {
    lastTick: null,
    lastSignalAt: null,
    log: [],
    receipts: {},
  });
  return {
    lastTick: state.lastTick ?? null,
    lastSignalAt: state.lastSignalAt ?? null,
    log: Array.isArray(state.log) ? state.log.slice(-80) : [],
    receipts: state.receipts ?? {},
  };
}

export function markKeeperTick(signalAt?: string): void {
  const state = readKeeper();
  state.lastTick = new Date().toISOString();
  if (signalAt) {
    state.lastSignalAt = signalAt;
  }
  writeJson(KEEPER_PATH, state);
}

export function appendKeeperLog(level: KeeperLevel, message: string): void {
  const state = readKeeper();
  state.log.push({ at: new Date().toISOString(), level, message });
  state.log = state.log.slice(-80);
  writeJson(KEEPER_PATH, state);
}

export function saveReceipt(receipt: ReceiptView): void {
  const state = readKeeper();
  state.receipts[receipt.wallet] = receipt;
  writeJson(KEEPER_PATH, state);
}