import { Connection, Keypair } from "@solana/web3.js";

import { loadKeypair } from "../../cli/env.ts";
import { loadDevnetFile, type DevnetFile } from "../../guard-chain/devnet.ts";
import { assertDevnet, connection } from "../config.ts";

export function guardConnection(): Connection {
  assertDevnet();
  return connection();
}

export function guardKeeper(): Keypair {
  return loadKeypair();
}

export function readDevnet(): DevnetFile {
  return loadDevnetFile();
}

export const RULES = {
  stopBps: 2_000,
  liquidityDropBps: 3_000,
  slippageBps: 500,
  expiryDays: 7,
} as const;

export const MAX_PRICE_AGE_SECONDS = 300;