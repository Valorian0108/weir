import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface DevnetToken {
  symbol: string;
  name: string;
  realMint: string;
  mint: string;
  tokenConfig: string;
  priceAccount: string;
  poolToken: string;
  poolUsdc: string;
  capUsdc: string;
  maxPriceAge: string;
  demo?: boolean;
}

export interface DevnetFile {
  cluster: string;
  program: string;
  globalConfig: string;
  usdcMint: string;
  usdcDecimals: number;
  tokens: DevnetToken[];
}

export function devnetFilePath(): string {
  return join(process.cwd(), "config", "devnet-tokens.json");
}

export function loadDevnetFile(): DevnetFile {
  return JSON.parse(readFileSync(devnetFilePath(), "utf8")) as DevnetFile;
}