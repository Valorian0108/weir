import { writeFileSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import { createMintToInstruction } from "@solana/spl-token";

import { loadKeypair } from "./env.ts";
import { decodeTokenConfig } from "../weir-chain/accounts.ts";
import { WeirClient } from "../weir-chain/client.ts";
import { weirDevnetFilePath, type WeirDevnetToken } from "../weir-chain/devnet.ts";
import { historyPda, tokenConfigPda } from "../weir-chain/pdas.ts";
import { PROGRAM_ID } from "../weir-chain/program.ts";
import { loadDevnetFile } from "../guard-chain/devnet.ts";
import { getMarketFor } from "../server/guard/market.ts";
import { assertDevnet, connection } from "../server/config.ts";

const DEPTH_FLOOR_USD = 1_000n * 1_000_000_000n;
const POOL_USDC = 1_500n * 1_000_000n;
const SCRIPTED_DEPTH_USD = 1_500n * 1_000_000_000n;
const SEED_SAMPLES = 10;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function main(): Promise<void> {
  assertDevnet();
  const conn = connection();
  const keeper = loadKeypair();
  const client = new WeirClient(conn, keeper);
  const old = loadDevnetFile();
  const usdcMint = new PublicKey(old.usdcMint);

  console.log(`weir setup as ${keeper.publicKey.toBase58()} on ${old.cluster}`);

  const treasury = await client.ensureAta(keeper.publicKey, usdcMint);
  console.log(`treasury ${treasury.toBase58()}`);

  const existingGlobal = await conn.getAccountInfo(client.configAddress, "confirmed");
  if (existingGlobal === null) {
    const result = await client.initializeGlobal(keeper, usdcMint, treasury, 50);
    console.log(`global config ${result.config.toBase58()} in ${result.signature}`);
  } else {
    const global = await client.fetchGlobal();
    if (!global.treasury.equals(treasury)) {
      throw new Error(
        `global config exists with treasury ${global.treasury.toBase58()}, expected ${treasury.toBase58()}`,
      );
    }
    console.log(`global config ${client.configAddress.toBase58()} exists`);
  }

  const tokens: WeirDevnetToken[] = [];
  for (const token of old.tokens) {
    const mint = new PublicKey(token.mint);
    const tokenConfig = tokenConfigPda(mint)[0];
    const history = historyPda(mint)[0];
    const info = await conn.getAccountInfo(tokenConfig, "confirmed");
    let poolToken: PublicKey;
    let poolUsdc: PublicKey;

    if (info === null) {
      const params = {
        primary: "scripted" as const,
        fallback: "none" as const,
        crossCheck: "none" as const,
        pythFeedId: new Uint8Array(32),
        pythAccount: PublicKey.default,
        pool: PublicKey.default,
        poolKind: "raydiumAmmV4" as const,
        quoteMint: usdcMint,
        quoteDecimals: 6,
        maxPriceAge: BigInt(token.maxPriceAge),
        maxConfBps: 100,
        maxDivergenceBps: 200,
        depthFloorUsd: DEPTH_FLOOR_USD,
        twapWindow: 300,
        minSamples: 10,
        capUsdc: BigInt(token.capUsdc),
        route: "testPool" as const,
        jupiterProgram: PublicKey.default,
      };
      const result = await client.initializeToken(keeper, mint, usdcMint, params);
      poolToken = result.testPoolToken;
      poolUsdc = result.testPoolUsdc;
      console.log(`${token.symbol} config ${result.tokenConfig.toBase58()} in ${result.signature}`);
      const fund = createMintToInstruction(usdcMint, poolUsdc, keeper.publicKey, POOL_USDC);
      await client.send([fund]);
      console.log(`${token.symbol} pool funded with 1,500 test USDC`);
    } else {
      const decoded = decodeTokenConfig(info.data);
      poolToken = decoded.testPoolToken;
      poolUsdc = decoded.testPoolUsdc;
      const balance = await conn.getTokenAccountBalance(poolUsdc, "confirmed").catch(() => null);
      const amount = balance === null ? 0n : BigInt(balance.value.amount);
      if (amount < POOL_USDC) {
        const fund = createMintToInstruction(usdcMint, poolUsdc, keeper.publicKey, POOL_USDC - amount);
        await client.send([fund]);
        console.log(`${token.symbol} pool topped up`);
      }
      console.log(`${token.symbol} config ${tokenConfig.toBase58()} exists`);
    }

    const market = await getMarketFor(token).catch((error) => {
      console.log(`${token.symbol} market failed, using 1 dollar: ${messageOf(error)}`);
      return { priceUsd: 1 };
    });
    const price = BigInt(Math.round(market.priceUsd * 1_000_000_000));
    for (let index = 0; index < SEED_SAMPLES; index += 1) {
      await client.observePrice(mint, price, SCRIPTED_DEPTH_USD);
    }
    console.log(`${token.symbol} history seeded at ${market.priceUsd}`);

    tokens.push({
      symbol: token.symbol,
      name: token.name,
      realMint: token.realMint,
      mint: token.mint,
      tokenConfig: tokenConfig.toBase58(),
      history: history.toBase58(),
      poolToken: poolToken.toBase58(),
      poolUsdc: poolUsdc.toBase58(),
      capUsdc: token.capUsdc,
      maxPriceAge: token.maxPriceAge,
      demo: token.demo,
    });
  }

  const file = {
    cluster: old.cluster,
    program: PROGRAM_ID.toBase58(),
    globalConfig: client.configAddress.toBase58(),
    treasury: treasury.toBase58(),
    usdcMint: usdcMint.toBase58(),
    usdcDecimals: 6,
    tokens,
  };
  writeFileSync(weirDevnetFilePath(), `${JSON.stringify(file, null, 2)}\n`);
  console.log(`wrote ${weirDevnetFilePath()}`);
}

main().catch((error: unknown) => {
  console.error(`weir setup failed: ${messageOf(error)}`);
  process.exitCode = 1;
});
