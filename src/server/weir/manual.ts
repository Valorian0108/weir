import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const PATH = join(process.cwd(), "data", "weir-manual-prices.json");

interface ManualPrice {
  priceUsd: string;
  at: string;
}

interface ManualFile {
  prices: Record<string, ManualPrice>;
}

function readFile(): ManualFile {
  if (!existsSync(PATH)) {
    return { prices: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(PATH, "utf8")) as Partial<ManualFile>;
    return { prices: parsed.prices ?? {} };
  } catch {
    return { prices: {} };
  }
}

function writeFile(file: ManualFile): void {
  mkdirSync(dirname(PATH), { recursive: true });
  writeFileSync(PATH, `${JSON.stringify(file, null, 2)}\n`);
}

export function readManualPrice(mint: string): bigint | null {
  const entry = readFile().prices[mint];
  if (entry === undefined) {
    return null;
  }
  try {
    return BigInt(entry.priceUsd);
  } catch {
    return null;
  }
}

export function setManualPrice(mint: string, priceUsd: bigint): void {
  const file = readFile();
  file.prices[mint] = { priceUsd: priceUsd.toString(), at: new Date().toISOString() };
  writeFile(file);
}

export function clearManualPrice(mint: string): void {
  const file = readFile();
  delete file.prices[mint];
  writeFile(file);
}