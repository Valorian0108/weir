import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  createMint,
  getAccount,
  getMint,
  mintTo,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";

import { GuardClient } from "../guard-chain/client.ts";
import { PROGRAM_ID } from "../guard-chain/program.ts";
import { poolUsdcPda, tokenConfigPda } from "../guard-chain/pdas.ts";
import type { GlobalConfigAccount } from "../guard-chain/accounts.ts";
import { loadKeypair, rpcUrl } from "./env.ts";

const OLD_TEST_USDC = new PublicKey("FAMMPE1KqAqLNwRxU2sgVki6y2722L2VSpVDWpVcdifs");
const CAP_USDC = 1_000n * 1_000_000n;
const POOL_USDC = 1_500n * 1_000_000n;
const MAX_PRICE_AGE = 60n;
const TEST_DECIMALS = 6;

interface TokenMeta {
  symbol: string;
  name: string;
  realMint: string;
  realDecimals: number;
  testDecimals: number;
  demo?: boolean;
}

interface SavedToken {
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
  demo: boolean;
}

interface SavedFile {
  tokens: SavedToken[];
}

function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function chooseUsdcMint(
  connection: Connection,
  payer: Keypair,
  global: GlobalConfigAccount | null,
): Promise<PublicKey> {
  if (global !== null) {
    return global.usdcMint;
  }
  const info = await connection.getAccountInfo(OLD_TEST_USDC, "confirmed");
  if (info !== null) {
    const mint = await getMint(connection, OLD_TEST_USDC, "confirmed", TOKEN_PROGRAM_ID);
    if (mint.mintAuthority?.equals(payer.publicKey)) {
      return OLD_TEST_USDC;
    }
  }
  return createMint(connection, payer, payer.publicKey, null, TEST_DECIMALS);
}

async function main(): Promise<void> {
  const connection = new Connection(rpcUrl(), "confirmed");
  const payer = loadKeypair();
  const client = new GuardClient(connection, payer);

  const metaPath = join(process.cwd(), "config", "tokens.json");
  const savedPath = join(process.cwd(), "config", "devnet-tokens.json");
  const meta = readJson<{ tokens: TokenMeta[] }>(metaPath, { tokens: [] });
  if (meta.tokens.length === 0) {
    throw new Error(`No tokens in ${metaPath}`);
  }
  const saved = readJson<SavedFile>(savedPath, { tokens: [] });

  let global: GlobalConfigAccount | null = null;
  try {
    global = await client.fetchGlobal();
    console.log(`global config exists: ${client.configAddress.toBase58()}`);
  } catch {
    global = null;
  }

  let usdcMint: PublicKey;
  if (global === null) {
    usdcMint = await chooseUsdcMint(connection, payer, null);
    const result = await client.initializeGlobal(payer.publicKey, usdcMint);
    console.log(`global config ${result.config.toBase58()} in ${result.signature}`);
    global = await client.fetchGlobal();
  } else {
    usdcMint = global.usdcMint;
  }
  console.log(`usdc mint: ${usdcMint.toBase58()} (${global.usdcDecimals} decimals)`);

  const results: SavedToken[] = [];
  for (const token of meta.tokens) {
    const previous = saved.tokens.find((entry) => entry.symbol === token.symbol);
    let mint: PublicKey;
    if (previous) {
      const info = await connection.getAccountInfo(new PublicKey(previous.mint), "confirmed");
      mint = info === null ? await createMint(connection, payer, payer.publicKey, null, TEST_DECIMALS) : new PublicKey(previous.mint);
    } else {
      mint = await createMint(connection, payer, payer.publicKey, null, TEST_DECIMALS);
    }

    let tokenConfig = tokenConfigPda(mint)[0];
    let priceAccount: PublicKey;
    let poolToken: PublicKey;
    let poolUsdc: PublicKey;
    try {
      const config = await client.fetchTokenConfig(mint);
      priceAccount = config.priceAccount;
      poolToken = config.poolToken;
      poolUsdc = config.poolUsdc;
      console.log(`${token.symbol}: token config exists at ${tokenConfig.toBase58()}`);
    } catch {
      const result = await client.initializeToken(
        mint,
        usdcMint,
        CAP_USDC,
        MAX_PRICE_AGE,
      );
      tokenConfig = result.tokenConfig;
      priceAccount = result.price;
      poolToken = result.poolToken;
      poolUsdc = result.poolUsdc;
      console.log(`${token.symbol}: token config ${tokenConfig.toBase58()} in ${result.signature}`);
    }

    const pool = await getAccount(connection, poolUsdc, "confirmed", TOKEN_PROGRAM_ID);
    if (pool.amount < POOL_USDC) {
      const signature = await mintTo(
        connection,
        payer,
        usdcMint,
        poolUsdc,
        payer,
        POOL_USDC - pool.amount,
      );
      console.log(`${token.symbol}: funded the pool with ${(POOL_USDC - pool.amount) / 1_000_000n} USDC in ${signature}`);
    }

    results.push({
      symbol: token.symbol,
      name: token.name,
      realMint: token.demo === true ? mint.toBase58() : token.realMint,
      mint: mint.toBase58(),
      tokenConfig: tokenConfig.toBase58(),
      priceAccount: priceAccount.toBase58(),
      poolToken: poolToken.toBase58(),
      poolUsdc: poolUsdc.toBase58(),
      capUsdc: CAP_USDC.toString(),
      maxPriceAge: MAX_PRICE_AGE.toString(),
      demo: token.demo === true,
    });
  }

  const record = {
    cluster: "devnet",
    program: PROGRAM_ID.toBase58(),
    globalConfig: client.configAddress.toBase58(),
    usdcMint: usdcMint.toBase58(),
    usdcDecimals: global.usdcDecimals,
    tokens: results,
  };
  writeFileSync(savedPath, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`wrote ${savedPath}`);
  console.log("the test tokens are worth zero; the five real tokens mirror the market, and DEMO is a simulation");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`setup failed: ${message}`);
  process.exitCode = 1;
});