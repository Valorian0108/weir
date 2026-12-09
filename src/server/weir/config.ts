import { Connection, Keypair } from "@solana/web3.js";

import { loadKeypair } from "../../cli/env.ts";
import { loadWeirDevnetFile, type WeirDevnetFile } from "../../weir-chain/devnet.ts";
import { assertDevnet, connection } from "../config.ts";

export function weirConnection(): Connection {
  assertDevnet();
  return connection();
}

export function weirKeeper(): Keypair {
  return loadKeypair();
}

export function readWeirDevnet(): WeirDevnetFile {
  return loadWeirDevnetFile();
}

export const WEIR_RULES = {
  stopBps: 2_000,
  liquidityDropBps: 3_000,
  slippageBps: 500,
  expiryDays: 7,
} as const;

export const WEIR_PRICE_DECIMALS = 9;
export const WEIR_USDC_DECIMALS = 6;