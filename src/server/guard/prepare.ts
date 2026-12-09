import { PublicKey, Transaction } from "@solana/web3.js";
import {
  createApproveInstruction,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

import { decodeMandate, decodePriceAccount } from "../../guard-chain/accounts.ts";
import { GuardClient } from "../../guard-chain/client.ts";
import {
  closeMandateInstruction,
  createMandateInstruction,
  revokeInstruction,
} from "../../guard-chain/encoding.ts";
import { usdcOut } from "../../guard-chain/math.ts";
import { authorityPda, globalConfigPda, mandatePda } from "../../guard-chain/pdas.ts";
import {
  guardConnection,
  guardKeeper,
  MAX_PRICE_AGE_SECONDS,
  readDevnet,
  RULES,
} from "./config.ts";
import { getMarketFor } from "./market.ts";

const EXPONENT = -8;
const DECIMALS = 6;

export interface OrderInput {
  wallet: string;
  token: string;
  amount?: string;
  demo?: boolean;
}

export interface PreparedOrder {
  transaction: string;
  mandate: string;
  authority: string;
  ownerToken: string;
  destination: string;
  amount: string;
  amountUsd: number;
  expiry: string;
  priceUsd: number;
}

export interface PreparedAction {
  transaction: string;
  mandate: string;
}

function tokenFor(symbol: string) {
  const file = readDevnet();
  const token = file.tokens.find((entry) => entry.symbol === symbol);
  if (token === undefined) {
    throw new Error(`unknown token ${symbol}`);
  }
  return { file, token };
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

function demoAmount(price: bigint): bigint {
  if (price <= 0n) {
    throw new Error("the price is not available");
  }
  const cap = 25n * 10n ** 6n;
  return (cap * 10n ** BigInt(DECIMALS - EXPONENT)) / (price * 10n ** BigInt(DECIMALS));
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

export async function prepareOrder(input: OrderInput): Promise<PreparedOrder> {
  const { file, token } = tokenFor(input.token);
  const conn = guardConnection();
  const owner = new PublicKey(input.wallet);
  const mint = new PublicKey(token.mint);
  const usdcMint = new PublicKey(file.usdcMint);

  const market = await getMarketFor(token);
  const price = BigInt(Math.round(market.priceUsd * 1e8));
  const demo = input.demo === true;
  const amount = demo ? demoAmount(price) : parseTokenAmount(input.amount ?? "");
  const stopBps = demo ? 300 : RULES.stopBps;
  const value = usdcOut(amount, price, EXPONENT, DECIMALS, DECIMALS);
  const cap = BigInt(token.capUsdc);
  if (value > cap) {
    throw new Error(
      `the order is above the $${Number(cap) / 10 ** DECIMALS} maximum for ${token.symbol}`,
    );
  }

  const ownerToken = getAssociatedTokenAddressSync(mint, owner);
  const balanceInfo = await conn
    .getTokenAccountBalance(ownerToken, "confirmed")
    .catch(() => null);
  const balance = balanceInfo === null ? 0n : BigInt(balanceInfo.value.amount);
  if (balance < amount) {
    throw new Error(
      `this wallet holds ${displayAmount(balance)} ${token.symbol}; get test tokens first`,
    );
  }

  const priceInfo = await conn
    .getAccountInfo(new PublicKey(token.priceAccount), "confirmed")
    .catch(() => null);
  const onchain = priceInfo !== null ? decodePriceAccount(priceInfo.data) : null;
  const now = Math.floor(Date.now() / 1_000);
  const fresh =
    onchain !== null &&
    onchain.price > 0n &&
    now - Number(onchain.publishTime) <= MAX_PRICE_AGE_SECONDS;
  if (!fresh) {
    await new GuardClient(conn, guardKeeper()).updatePrice(
      mint,
      price,
      EXPONENT,
      BigInt(now),
    );
  }

  const [mandate] = mandatePda(owner, mint);
  const [authority] = authorityPda(mandate);
  const destination = getAssociatedTokenAddressSync(usdcMint, owner);
  const expiry = BigInt(now + RULES.expiryDays * 24 * 60 * 60);
  const { blockhash } = await conn.getLatestBlockhash("confirmed");

  const transaction = new Transaction({ feePayer: owner, recentBlockhash: blockhash });
  transaction.add(
    createAssociatedTokenAccountIdempotentInstruction(
      owner,
      destination,
      owner,
      usdcMint,
    ),
  );
  transaction.add(createApproveInstruction(ownerToken, authority, owner, amount));
  transaction.add(
    createMandateInstruction(
      {
        owner,
        config: globalConfigPda()[0],
        mint,
        tokenConfig: new PublicKey(token.tokenConfig),
        price: new PublicKey(token.priceAccount),
        mandate,
        authority,
        ownerToken,
        destination,
      },
      {
        amount,
        stopBps,
        liquidityDropBps: RULES.liquidityDropBps,
        slippageBps: RULES.slippageBps,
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
    amountUsd: Number(value) / 10 ** DECIMALS,
    expiry: expiry.toString(),
    priceUsd: market.priceUsd,
  };
}

export async function prepareCancel(wallet: string, symbol: string): Promise<PreparedAction> {
  const { token } = tokenFor(symbol);
  const conn = guardConnection();
  const owner = new PublicKey(wallet);
  const mint = new PublicKey(token.mint);
  const [mandate] = mandatePda(owner, mint);
  const info = await conn.getAccountInfo(mandate, "confirmed").catch(() => null);
  if (info === null) {
    throw new Error(`this wallet has no order for ${symbol}`);
  }
  const decoded = decodeMandate(info.data);
  if (decoded.status !== "active") {
    throw new Error(`the order is ${decoded.status}`);
  }
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const transaction = new Transaction({ feePayer: owner, recentBlockhash: blockhash });
  transaction.add(
    revokeInstruction({ owner, mandate, ownerToken: decoded.ownerToken }),
  );
  return {
    transaction: transaction
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64"),
    mandate: mandate.toBase58(),
  };
}

export async function prepareClose(wallet: string, symbol: string): Promise<PreparedAction> {
  const { token } = tokenFor(symbol);
  const conn = guardConnection();
  const owner = new PublicKey(wallet);
  const mint = new PublicKey(token.mint);
  const [mandate] = mandatePda(owner, mint);
  const info = await conn.getAccountInfo(mandate, "confirmed").catch(() => null);
  if (info === null) {
    throw new Error(`this wallet has no order for ${symbol}`);
  }
  const decoded = decodeMandate(info.data);
  if (decoded.status !== "exited" && decoded.status !== "revoked") {
    throw new Error("the order is still active; cancel it first");
  }
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const transaction = new Transaction({ feePayer: owner, recentBlockhash: blockhash });
  transaction.add(closeMandateInstruction({ owner, mandate }));
  return {
    transaction: transaction
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64"),
    mandate: mandate.toBase58(),
  };
}