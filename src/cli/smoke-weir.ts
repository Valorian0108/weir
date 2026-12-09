import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

import { usdcOut } from "../guard-chain/math.ts";
import { WeirClient } from "../weir-chain/client.ts";
import { getMarketFor } from "../server/guard/market.ts";
import { loadWeirDevnetFile } from "../weir-chain/devnet.ts";
import { mandatePda } from "../weir-chain/pdas.ts";
import { WEIR_PRICE_DECIMALS, WEIR_USDC_DECIMALS, weirConnection } from "../server/weir/config.ts";
import { loadKeypair } from "./env.ts";

const HOLDER_PATH = join(process.cwd(), ".keys", "weir-smoke-holder.json");
const ORDER_TOKENS = 100n * 1_000_000n;
const HOLDER_TOKENS = 1_000n * 1_000_000n;
const POOL_DEPTH_USD = 1_500n * 1_000_000_000n;
const SAMPLE_COUNT = 32;
const CONFIRM_WAIT_MS = 31_000;

function holderKeypair(): Keypair {
  if (existsSync(HOLDER_PATH)) {
    const secret = JSON.parse(readFileSync(HOLDER_PATH, "utf8")) as number[];
    return Keypair.fromSecretKey(Uint8Array.from(secret));
  }
  const holder = Keypair.generate();
  writeFileSync(HOLDER_PATH, JSON.stringify(Array.from(holder.secretKey)));
  return holder;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const conn = weirConnection();
  const keeper = loadKeypair();
  const holder = holderKeypair();
  const keeperClient = new WeirClient(conn, keeper);
  const holderClient = new WeirClient(conn, holder);
  const file = loadWeirDevnetFile();
  const token = file.tokens.find((entry) => entry.symbol === "WIF");
  if (token === undefined) {
    throw new Error("WIF is missing from config/weir-devnet.json; run setup:weir first");
  }
  const mint = new PublicKey(token.mint);
  const usdcMint = new PublicKey(file.usdcMint);
  const ownerToken = getAssociatedTokenAddressSync(mint, holder.publicKey);
  const destination = getAssociatedTokenAddressSync(usdcMint, holder.publicKey);
  const [mandateKey] = mandatePda(holder.publicKey, mint);

  console.log(`keeper ${keeper.publicKey.toBase58()} holder ${holder.publicKey.toBase58()}`);

  const setup: Transaction = new Transaction();
  setup.add(
    SystemProgram.transfer({
      fromPubkey: keeper.publicKey,
      toPubkey: holder.publicKey,
      lamports: 200_000_000,
    }),
  );
  setup.add(
    createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, ownerToken, holder.publicKey, mint),
  );
  setup.add(
    createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, destination, holder.publicKey, usdcMint),
  );
  setup.add(createMintToInstruction(mint, ownerToken, keeper.publicKey, HOLDER_TOKENS));
  await keeperClient.send(setup.instructions);
  console.log("holder funded with SOL, WIF and a USDC account");

  const stale = await keeperClient.fetchHistory(mint);
  let reference = stale.twapUsd;
  if (reference === 0n) {
    const market = await getMarketFor(token);
    reference = BigInt(Math.round(market.priceUsd * 1_000_000_000));
  }
  if (reference === 0n) {
    throw new Error("no reference price for WIF; run setup:weir first");
  }
  for (let index = 0; index < 10; index += 1) {
    await keeperClient.observePrice(mint, reference, POOL_DEPTH_USD);
  }
  const history = await keeperClient.fetchHistory(mint);
  if (!history.twapValid || history.twapUsd === 0n) {
    throw new Error("the WIF history is not valid after the refresh");
  }
  const high = history.twapUsd;
  const sellPrice = (high * 8_000n) / 10_000n;
  const expiry = BigInt(Math.floor(Date.now() / 1_000) + 7 * 24 * 3_600);
  const prepared = await holderClient.prepareCreateMandate({
    owner: holder.publicKey,
    mint,
    ownerToken,
    destination,
    amount: ORDER_TOKENS,
    stopBps: 2_000,
    liquidityDropBps: 3_000,
    slippageBps: 500,
    expiry,
  });
  prepared.transaction.sign(holder);
  const createSignature = await conn.sendRawTransaction(prepared.transaction.serialize(), {
    skipPreflight: false,
    preflightCommitment: "confirmed",
  });
  await conn.confirmTransaction(createSignature, "confirmed");
  console.log(`order ${mandateKey.toBase58()} created in ${createSignature}`);

  const low = (high * 1_000n) / 10_000n;
  for (let index = 0; index < SAMPLE_COUNT; index += 1) {
    await keeperClient.observePrice(mint, low, POOL_DEPTH_USD);
  }
  await keeperClient.syncMandates(mint, [mandateKey]);
  console.log("first confirmation armed");
  await sleep(CONFIRM_WAIT_MS);
  await keeperClient.observePrice(mint, low, POOL_DEPTH_USD);
  await keeperClient.syncMandates(mint, [mandateKey]);

  const before = await keeperClient.fetchMandate(holder.publicKey, mint);
  if (before.belowCount < 2) {
    throw new Error(`the price confirmation is ${before.belowCount}, expected 2`);
  }

  const quote = usdcOut(ORDER_TOKENS, sellPrice, -WEIR_PRICE_DECIMALS, 6, WEIR_USDC_DECIMALS);
  const exitSignature = await keeperClient.executeTestPoolExit({
    mint,
    owner: holder.publicKey,
    ownerToken,
    destination,
    mandateId: before.mandateId,
    quotedUsdcOut: quote,
    trigger: 0,
  });
  const receipt = await keeperClient.getReceipt(exitSignature);
  const after = await keeperClient.fetchMandate(holder.publicKey, mint);
  const wif = await conn.getTokenAccountBalance(ownerToken, "confirmed");
  const usdc = await conn.getTokenAccountBalance(destination, "confirmed");

  console.log(`exit ${exitSignature} at ${receipt.slot}`);
  console.log(`status ${after.status} net ${after.usdcOut} fee ${after.feeUsdc}`);
  console.log(`holder WIF ${wif.value.uiAmountString} USDC ${usdc.value.uiAmountString}`);
  if (after.status !== "exited") {
    throw new Error(`the order is ${after.status}, expected exited`);
  }
}

main().catch((error: unknown) => {
  console.error(`weir smoke failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
