import { PublicKey } from "@solana/web3.js";

import { usdcOut } from "../../guard-chain/math.ts";
import { WeirClient } from "../../weir-chain/client.ts";
import type { TestExitResult } from "../guard/exit.ts";
import {
  WEIR_PRICE_DECIMALS,
  WEIR_USDC_DECIMALS,
  readWeirDevnet,
  weirConnection,
  weirKeeper,
} from "./config.ts";
import { appendWeirActivity, writeWeirReceipt } from "./store.ts";

export async function executeWeirTestExit(
  wallet: string,
  symbol: string,
): Promise<TestExitResult> {
  const file = readWeirDevnet();
  const token = file.tokens.find((entry) => entry.symbol === symbol);
  if (token === undefined) {
    throw new Error(`unknown token ${symbol}`);
  }
  const conn = weirConnection();
  const client = new WeirClient(conn, weirKeeper());
  const owner = new PublicKey(wallet);
  const mint = new PublicKey(token.mint);
  const mandate = await client.fetchMandate(owner, mint).catch(() => null);
  if (mandate === null) {
    throw new Error(`this wallet has no order for ${symbol}`);
  }
  if (mandate.status !== "active") {
    throw new Error(`the order is ${mandate.status}`);
  }
  const tokenConfig = await client.fetchTokenConfig(mint);
  const quote = usdcOut(
    mandate.amount,
    mandate.sellPriceUsd,
    -WEIR_PRICE_DECIMALS,
    tokenConfig.tokenDecimals,
    WEIR_USDC_DECIMALS,
  );
  const signature = await client.executeTestPoolExit({
    mint,
    owner,
    ownerToken: mandate.ownerToken,
    destination: mandate.destination,
    mandateId: mandate.mandateId,
    quotedUsdcOut: quote,
    trigger: 0,
  });
  const receipt = await client.getReceipt(signature);
  const sold = Number(receipt.receipt.amountIn) / 10 ** WEIR_USDC_DECIMALS;
  const usdc = Number(receipt.receipt.netUsdc) / 10 ** WEIR_USDC_DECIMALS;
  const exitPrice = Number(receipt.receipt.twapUsd) / 10 ** WEIR_PRICE_DECIMALS;
  const soldText = sold.toLocaleString("en-US");
  writeWeirReceipt({
    owner: owner.toBase58(),
    mint: token.mint,
    amountIn: receipt.receipt.amountIn.toString(),
    amountOut: receipt.receipt.netUsdc.toString(),
    price: receipt.receipt.twapUsd.toString(),
    triggerPrice: mandate.sellPriceUsd.toString(),
    exponent: -WEIR_PRICE_DECIMALS,
    publishTime: receipt.receipt.timestamp.toString(),
    timestamp: receipt.receipt.timestamp.toString(),
    signature,
    slot: receipt.slot,
  });
  appendWeirActivity(
    token.mint,
    `Sold ${soldText} ${symbol} for ${usdc.toFixed(2)} USDC at $${exitPrice}.`,
  );

  return {
    signature,
    slot: receipt.slot,
    receipt: {
      amountIn: receipt.receipt.amountIn.toString(),
      amountOut: receipt.receipt.netUsdc.toString(),
      price: receipt.receipt.twapUsd.toString(),
      triggerPrice: mandate.sellPriceUsd.toString(),
      exponent: -WEIR_PRICE_DECIMALS,
      publishTime: receipt.receipt.timestamp.toString(),
      timestamp: receipt.receipt.timestamp.toString(),
    },
  };
}