import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface WeirDevnetToken {
  symbol: string;
  name: string;
  realMint: string;
  mint: string;
  tokenConfig: string;
  history: string;
  poolToken: string;
  poolUsdc: string;
  capUsdc: string;
  maxPriceAge: string;
  demo?: boolean;
}

export interface WeirDevnetFile {
  cluster: string;
  program: string;
  globalConfig: string;
  treasury: string;
  usdcMint: string;
  usdcDecimals: number;
  tokens: WeirDevnetToken[];
}

export function weirDevnetFilePath(): string {
  return join(process.cwd(), "config", "weir-devnet.json");
}

export function loadWeirDevnetFile(): WeirDevnetFile {
  return JSON.parse(readFileSync(weirDevnetFilePath(), "utf8")) as WeirDevnetFile;
}