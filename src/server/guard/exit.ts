import { PublicKey } from "@solana/web3.js";

import { decodeMandate } from "../../guard-chain/accounts.ts";
import { GuardClient } from "../../guard-chain/client.ts";
import { usdcOut } from "../../guard-chain/math.ts";
import { mandatePda } from "../../guard-chain/pdas.ts";
import { guardConnection, guardKeeper, readDevnet } from "./config.ts";
import { getMarketFor } from "./market.ts";
import { appendActivity, writeStoredReceipt } from "./store.ts";

const EXPONENT = -8;
const DECIMALS = 6;

export interface TestExitResult {
  signature: string;
  slot: number;
  receipt: {
    amountIn: string;
    amountOut: string;
    price: string;
    triggerPrice: string;
    exponent: number;
    publishTime: string;
    timestamp: string;
  };
}

export async function executeTestExit(
  wallet: string,
  symbol: string,
  triggerPrice?: bigint,
): Promise<TestExitResult> {
  const file = readDevnet();
  const token = file.tokens.find((entry) => entry.symbol === symbol);
  if (token === undefined) {
    throw new Error(`unknown token ${symbol}`);
  }
  const conn = guardConnection();
  const owner = new PublicKey(wallet);
  const mint = new PublicKey(token.mint);
  const [mandateKey] = mandatePda(owner, mint);
  const info = await conn.getAccountInfo(mandateKey, "confirmed").catch(() => null);
  if (info === null) {
    throw new Error(`this wallet has no order for ${symbol}`);
  }
  const mandate = decodeMandate(info.data);
  if (mandate.status !== "active") {
    throw new Error(`the order is ${mandate.status}`);
  }

  const market = await getMarketFor(token);
  const price = BigInt(Math.round(market.priceUsd * 1e8));
  const now = Math.floor(Date.now() / 1_000);
  const quote = usdcOut(mandate.amount, price, EXPONENT, DECIMALS, DECIMALS);
  const trigger = triggerPrice ?? price;

  const client = new GuardClient(conn, guardKeeper());
  const signature = await client.updateAndExit({
    mint,
    owner,
    ownerToken: mandate.ownerToken,
    destination: mandate.destination,
    poolToken: new PublicKey(token.poolToken),
    poolUsdc: new PublicKey(token.poolUsdc),
    mandateId: mandate.mandateId,
    quotedUsdcOut: quote,
    triggerPrice: trigger,
    price,
    exponent: EXPONENT,
    publishTime: BigInt(now),
  });
  const receipt = await client.getReceipt(signature);
  writeStoredReceipt({
    owner: wallet,
    mint: token.mint,
    amountIn: receipt.receipt.amountIn.toString(),
    amountOut: receipt.receipt.amountOut.toString(),
    price: receipt.receipt.price.toString(),
    triggerPrice: receipt.receipt.triggerPrice.toString(),
    exponent: receipt.receipt.exponent,
    publishTime: receipt.receipt.publishTime.toString(),
    timestamp: receipt.receipt.timestamp.toString(),
    signature,
    slot: receipt.slot,
  });
  const sold = Number(receipt.receipt.amountIn) / 10 ** DECIMALS;
  const usdc = Number(receipt.receipt.amountOut) / 10 ** DECIMALS;
  const exitPrice = Number(receipt.receipt.price) / 10 ** (-receipt.receipt.exponent);
  appendActivity(
    token.mint,
    `Sold ${sold.toLocaleString("en-US")} ${symbol} for ${usdc.toFixed(2)} USDC at $${exitPrice}.`,
  );

  return {
    signature,
    slot: receipt.slot,
    receipt: {
      amountIn: receipt.receipt.amountIn.toString(),
      amountOut: receipt.receipt.amountOut.toString(),
      price: receipt.receipt.price.toString(),
      triggerPrice: receipt.receipt.triggerPrice.toString(),
      exponent: receipt.receipt.exponent,
      publishTime: receipt.receipt.publishTime.toString(),
      timestamp: receipt.receipt.timestamp.toString(),
    },
  };
}