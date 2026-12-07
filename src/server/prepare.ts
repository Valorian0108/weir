import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import {
  createApproveInstruction,
  createAssociatedTokenAccountIdempotentInstruction,
  createRevokeInstruction,
  getAssociatedTokenAddressSync,
  getMint,
} from "@solana/spl-token";

import { decodeMandate } from "../chain/accounts.ts";
import { createMandateInstruction, revokeInstruction } from "../chain/encoding.ts";
import { authorityPda, configPda, mandatePda } from "../chain/pdas.ts";
import { readConfig } from "./config.ts";

export interface MandateInput {
  wallet: string;
  amount: string;
  stopBps: number;
  liquidityDropBps: number;
  slippageBps: number;
  expiryDays: number;
}

export interface PreparedMandate {
  transaction: string;
  mandate: string;
  authority: string;
  ownerToken: string;
  destination: string;
  amount: string;
  expiry: string;
}

function requireInteger(name: string, value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number between ${min} and ${max}`);
  }
  return value;
}

function parseTokenAmount(value: unknown, decimals: number): bigint {
  if (typeof value !== "string" || !/^\d+(\.\d+)?$/.test(value)) {
    throw new Error("amount must be a positive decimal number");
  }
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) {
    throw new Error(`amount has more than ${decimals} decimal places`);
  }
  const amount =
    BigInt(whole) * 10n ** BigInt(decimals) +
    BigInt(fraction.padEnd(decimals, "0") || "0");
  if (amount <= 0n) {
    throw new Error("amount must be greater than zero");
  }
  return amount;
}

function displayAmount(amount: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const whole = amount / base;
  const fraction = (amount % base)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");
  return fraction.length > 0 ? `${whole}.${fraction}` : `${whole}`;
}

export async function prepareMandate(
  conn: Connection,
  input: MandateInput,
): Promise<PreparedMandate> {
  const owner = new PublicKey(input.wallet);
  const config = await readConfig(conn);
  const mint = await getMint(conn, config.tokenMint, "confirmed");
  const amount = parseTokenAmount(input.amount, mint.decimals);
  const stopBps = requireInteger("stopBps", input.stopBps, 100, 5_000);
  const liquidityDropBps = requireInteger(
    "liquidityDropBps",
    input.liquidityDropBps,
    500,
    8_000,
  );
  const slippageBps = requireInteger("slippageBps", input.slippageBps, 100, 1_000);
  const expiryDays = requireInteger("expiryDays", input.expiryDays, 1, 30);

  if (amount > config.capAmount) {
    throw new Error(
      `the amount is above the ${displayAmount(config.capAmount, mint.decimals)} VLT cap`,
    );
  }

  const ownerToken = getAssociatedTokenAddressSync(config.tokenMint, owner);
  const destination = getAssociatedTokenAddressSync(config.usdcMint, owner);
  const balanceInfo = await conn
    .getTokenAccountBalance(ownerToken, "confirmed")
    .catch(() => null);
  const balance = balanceInfo === null ? 0n : BigInt(balanceInfo.value.amount);
  if (balance <= 0n) {
    throw new Error("this wallet holds no test VLT; use the devnet faucet first");
  }
  if (balance < amount) {
    throw new Error(
      `this wallet holds ${displayAmount(balance, mint.decimals)} VLT; the mandate needs ${displayAmount(amount, mint.decimals)}`,
    );
  }

  const [mandate] = mandatePda(owner, config.tokenMint);
  const [authority] = authorityPda(mandate);
  const expiry = BigInt(Math.floor(Date.now() / 1000) + expiryDays * 24 * 60 * 60);
  const { blockhash } = await conn.getLatestBlockhash("confirmed");

  const transaction = new Transaction({ feePayer: owner, recentBlockhash: blockhash });
  transaction.add(
    createAssociatedTokenAccountIdempotentInstruction(
      owner,
      destination,
      owner,
      config.usdcMint,
    ),
  );
  transaction.add(createApproveInstruction(ownerToken, authority, owner, amount));
  transaction.add(
    createMandateInstruction(
      {
        owner,
        config: configPda()[0],
        mandate,
        authority,
        ownerToken,
        destination,
      },
      { amount, stopBps, liquidityDropBps, slippageBps, expiry },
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
    expiry: expiry.toString(),
  };
}

export async function prepareRevoke(
  conn: Connection,
  wallet: string,
): Promise<{ transaction: string; mandate: string }> {
  const owner = new PublicKey(wallet);
  const config = await readConfig(conn);
  const [mandate] = mandatePda(owner, config.tokenMint);
  const info = await conn.getAccountInfo(mandate, "confirmed");
  if (info === null) {
    throw new Error("this wallet has no mandate");
  }
  const decoded = decodeMandate(info.data);
  if (decoded.status !== "active") {
    throw new Error(`the mandate is ${decoded.status}`);
  }
  if (!decoded.owner.equals(owner)) {
    throw new Error("the mandate belongs to another wallet");
  }

  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const transaction = new Transaction({ feePayer: owner, recentBlockhash: blockhash });
  transaction.add(revokeInstruction({ mandate, owner }));
  transaction.add(createRevokeInstruction(decoded.ownerToken, owner));

  return {
    transaction: transaction
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64"),
    mandate: mandate.toBase58(),
  };
}