import { Transaction } from "@solana/web3.js";
import { PublicKey } from "@solana/web3.js";
import {
  createApproveInstruction,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

import { usdcOut } from "../../guard-chain/math.ts";
import { WeirClient } from "../../weir-chain/client.ts";
import { createMandateInstruction } from "../../weir-chain/encoding.ts";
import { authorityPda, mandatePda } from "../../weir-chain/pdas.ts";
import type { PreparedAction, PreparedOrder } from "../guard/prepare.ts";
import {
  WEIR_PRICE_DECIMALS,
  WEIR_RULES,
  WEIR_USDC_DECIMALS,
  readWeirDevnet,
  weirConnection,
} from "./config.ts";

const DECIMALS = 6;
const EXPONENT = -WEIR_PRICE_DECIMALS;

export interface WeirOrderInput {
  wallet: string;
  token: string;
  amount?: string;
  demo?: boolean;
}

function parseTokenAmount(value: string): bigint {
  if (!/^\d+(\.\d+)?$/.test(value)) {
    throw new Error("the amount must be a positive number");
  }
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > DECIMALS) {
    throw new Error(`the amount has more than ${DECIMALS} decimal places`);
  }
  const amount =
    BigInt(whole) * 10n ** BigInt(DECIMALS) +
    BigInt(fraction.padEnd(DECIMALS, "0") || "0");
  if (amount <= 0n) {
    throw new Error("the amount must be greater than zero");
  }
  return amount;
}

function demoAmount(price9: bigint): bigint {
  if (price9 <= 0n) {
    throw new Error("the price is not available");
  }
  const cap = 25n * 10n ** 6n;
  return (cap * 10n ** BigInt(WEIR_PRICE_DECIMALS)) / price9;
}

function displayAmount(amount: bigint): string {
  const base = 10n ** BigInt(DECIMALS);
  const whole = amount / base;
  const fraction = (amount % base)
    .toString()
    .padStart(DECIMALS, "0")
    .replace(/0+$/, "");
  return fraction.length > 0 ? `${whole}.${fraction}` : `${whole}`;
}

export async function prepareWeirOrder(input: WeirOrderInput): Promise<PreparedOrder> {
  const file = readWeirDevnet();
  const token = file.tokens.find((entry) => entry.symbol === input.token);
  if (token === undefined) {
    throw new Error(`unknown token ${input.token}`);
  }
  const conn = weirConnection();
  const client = new WeirClient(conn);
  const owner = new PublicKey(input.wallet);
  const mint = new PublicKey(token.mint);
  const usdcMint = new PublicKey(file.usdcMint);
  const tokenConfig = await client.fetchTokenConfig(mint);
  const history = await client.fetchHistory(mint);
  const now = Math.floor(Date.now() / 1_000);
  if (!history.twapValid || history.twapUsd <= 0n) {
    throw new Error("the price monitor is not ready yet; try again in a moment");
  }
  if (now - Number(history.twapAt) > Number(tokenConfig.maxPriceAge)) {
    throw new Error("the on-chain price is stale; the monitor is updating; try again in a moment");
  }

  const demo = input.demo === true;
  const amount = demo ? demoAmount(history.twapUsd) : parseTokenAmount(input.amount ?? "");
  const stopBps = demo ? 300 : WEIR_RULES.stopBps;
  const value = usdcOut(amount, history.twapUsd, EXPONENT, tokenConfig.tokenDecimals, WEIR_USDC_DECIMALS);
  if (value > tokenConfig.capUsdc) {
    throw new Error(
      `the order is above the $${Number(tokenConfig.capUsdc) / 10 ** DECIMALS} maximum for ${token.symbol}`,
    );
  }

  const ownerToken = getAssociatedTokenAddressSync(mint, owner);
  const balanceInfo = await conn.getTokenAccountBalance(ownerToken, "confirmed").catch(() => null);
  const balance = balanceInfo === null ? 0n : BigInt(balanceInfo.value.amount);
  if (balance < amount) {
    throw new Error(
      `this wallet holds ${displayAmount(balance)} ${token.symbol}; get test tokens first`,
    );
  }

  const destination = getAssociatedTokenAddressSync(usdcMint, owner);
  const [mandate] = mandatePda(owner, mint);
  const [authority] = authorityPda(mandate);
  const expiry = BigInt(now + WEIR_RULES.expiryDays * 24 * 60 * 60);
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const transaction = new Transaction({ feePayer: owner, recentBlockhash: blockhash });
  transaction.add(
    createAssociatedTokenAccountIdempotentInstruction(owner, destination, owner, usdcMint),
  );
  transaction.add(createApproveInstruction(ownerToken, authority, owner, amount));
  transaction.add(
    createMandateInstruction(
      {
        owner,
        config: client.configAddress,
        mint,
        tokenConfig: new PublicKey(token.tokenConfig),
        history: new PublicKey(token.history),
        mandate,
        authority,
        ownerToken,
        destination,
      },
      {
        amount,
        stopBps,
        liquidityDropBps: WEIR_RULES.liquidityDropBps,
        slippageBps: WEIR_RULES.slippageBps,
        expiry,
      },
    ),
  );

  return {
    transaction: transaction
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64"),
    mandate: mandate.toBase58(),
    authority: authority.toBase58(),
    ownerToken: ownerToken.toBase58(),
    destination: destination.toBase58(),
    amount: amount.toString(),
    amountUsd: Number(value) / 10 ** WEIR_USDC_DECIMALS,
    expiry: expiry.toString(),
    priceUsd: Number(history.twapUsd) / 10 ** WEIR_PRICE_DECIMALS,
  };
}

export async function prepareWeirCancel(wallet: string, symbol: string): Promise<PreparedAction> {
  const file = readWeirDevnet();
  const token = file.tokens.find((entry) => entry.symbol === symbol);
  if (token === undefined) {
    throw new Error(`unknown token ${symbol}`);
  }
  const conn = weirConnection();
  const client = new WeirClient(conn);
  const owner = new PublicKey(wallet);
  const mint = new PublicKey(token.mint);
  const mandate = await client.fetchMandate(owner, mint).catch(() => null);
  if (mandate === null) {
    throw new Error(`this wallet has no order for ${symbol}`);
  }
  if (mandate.status !== "active") {
    throw new Error(`the order is ${mandate.status}`);
  }
  const prepared = await client.prepareRevoke(owner, mint, mandate.ownerToken);
  return {
    transaction: prepared.transaction
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64"),
    mandate: prepared.mandate.toBase58(),
  };
}

export async function prepareWeirClose(wallet: string, symbol: string): Promise<PreparedAction> {
  const file = readWeirDevnet();
  const token = file.tokens.find((entry) => entry.symbol === symbol);
  if (token === undefined) {
    throw new Error(`unknown token ${symbol}`);
  }
  const conn = weirConnection();
  const client = new WeirClient(conn);
  const owner = new PublicKey(wallet);
  const mint = new PublicKey(token.mint);
  const mandate = await client.fetchMandate(owner, mint).catch(() => null);
  if (mandate === null) {
    throw new Error(`this wallet has no order for ${symbol}`);
  }
  if (mandate.status === "active") {
    throw new Error("the order is still active; cancel it first");
  }
  const prepared = await client.prepareClose(owner, mint, mandate.ownerToken);
  return {
    transaction: prepared.transaction
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64"),
    mandate: prepared.mandate.toBase58(),
  };
}
