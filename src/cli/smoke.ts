import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Connection, PublicKey } from "@solana/web3.js";
import { getAccount, mintTo } from "@solana/spl-token";

import { GuardClient } from "../guard-chain/client.ts";
import { usdcOut } from "../guard-chain/math.ts";
import { loadKeypair, rpcUrl } from "./env.ts";

interface SavedToken {
  symbol: string;
  realMint: string;
  mint: string;
  tokenConfig: string;
  priceAccount: string;
  poolToken: string;
  poolUsdc: string;
}

interface SavedFile {
  usdcMint: string;
  tokens: SavedToken[];
}

async function livePrice(realMint: string): Promise<number> {
  const response = await fetch(
    `https://lite-api.jup.ag/tokens/v2/search?query=${encodeURIComponent(realMint)}`,
  );
  if (!response.ok) {
    throw new Error(`price request failed with ${response.status}`);
  }
  const list = (await response.json()) as Array<{ id: string; usdPrice?: number }>;
  const token = list.find((entry) => entry.id === realMint) ?? list[0];
  if (!token || typeof token.usdPrice !== "number") {
    throw new Error(`no price for ${realMint}`);
  }
  return token.usdPrice;
}

async function main(): Promise<void> {
  const savedPath = join(process.cwd(), "config", "devnet-tokens.json");
  const saved = JSON.parse(readFileSync(savedPath, "utf8")) as SavedFile;
  const wif = saved.tokens.find((entry) => entry.symbol === "WIF");
  if (!wif) {
    throw new Error("WIF is not in devnet-tokens.json; run setup:devnet first");
  }

  const connection = new Connection(rpcUrl(), "confirmed");
  const payer = loadKeypair();
  const client = new GuardClient(connection, payer);
  const mint = new PublicKey(wif.mint);
  const usdcMint = new PublicKey(saved.usdcMint);
  const poolToken = new PublicKey(wif.poolToken);
  const poolUsdc = new PublicKey(wif.poolUsdc);

  const ownerToken = await client.ensureAta(payer.publicKey, mint);
  const destination = await client.ensureAta(payer.publicKey, usdcMint);
  const amount = 5_000n * 1_000_000n;
  const before = await getAccount(connection, ownerToken, "confirmed");
  if (before.amount < amount) {
    const signature = await mintTo(
      connection,
      payer,
      mint,
      ownerToken,
      payer,
      amount - before.amount,
    );
    console.log(`minted ${(amount - before.amount) / 1_000_000n} WIF in ${signature}`);
  }

  const priceUsd = await livePrice(wif.realMint);
  const exponent = -8;
  const price = BigInt(Math.round(priceUsd * 1e8));
  const now = BigInt(Math.floor(Date.now() / 1000));
  const priceSignature = await client.updatePrice(mint, price, exponent, now);
  console.log(`price $${priceUsd} (${price} x 10^${exponent}) in ${priceSignature}`);

  const expiry = now + 7n * 24n * 3_600n;
  const created = await client.createMandate({
    mint,
    ownerToken,
    destination,
    amount,
    stopBps: 2_000,
    liquidityDropBps: 3_000,
    slippageBps: 500,
    expiry,
  });
  console.log(`order ${created.mandate.toBase58()} in ${created.signature}`);

  const mandate = await client.fetchMandate(payer.publicKey, mint);
  const quote = usdcOut(amount, price, exponent, 6, 6);
  console.log(
    `order id ${mandate.mandateId}; amount ${amount / 1_000_000n} WIF; quote ${quote} USDC raw`,
  );

  const exitSignature = await client.updateAndExit({
    mint,
    owner: payer.publicKey,
    ownerToken,
    destination,
    poolToken,
    poolUsdc,
    mandateId: mandate.mandateId,
    quotedUsdcOut: quote,
    triggerPrice: price,
    price,
    exponent,
    publishTime: now,
  });
  console.log(`exit ${exitSignature}`);

  const receipt = await client.getReceipt(exitSignature);
  console.log(
    `receipt: amountIn=${receipt.receipt.amountIn} amountOut=${receipt.receipt.amountOut} price=${receipt.receipt.price} exponent=${receipt.receipt.exponent} slot=${receipt.slot}`,
  );

  const after = await client.fetchMandate(payer.publicKey, mint);
  console.log(`status after: ${after.status}; usdc out: ${after.usdcOut}`);

  const usdcAfter = await getAccount(connection, destination, "confirmed");
  const poolAfter = await getAccount(connection, poolUsdc, "confirmed");
  const wifAfter = await getAccount(connection, ownerToken, "confirmed");
  console.log(
    `balances: WIF ${wifAfter.amount} raw; USDC ${usdcAfter.amount} raw; pool USDC ${poolAfter.amount} raw`,
  );

  const closeSignature = await client.close(mint);
  console.log(`closed in ${closeSignature}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`smoke failed: ${message}`);
  process.exitCode = 1;
});