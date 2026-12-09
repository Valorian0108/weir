import { PublicKey } from "@solana/web3.js";

import { ACCOUNT_DISCRIMINATOR, ACCOUNT_SIZE, EVENT_DISCRIMINATOR } from "./program.ts";

export type MandateStatus = "active" | "exited" | "revoked" | "expired";

const STATUS: readonly MandateStatus[] = ["active", "exited", "revoked"];

export interface GlobalConfigAccount {
  admin: PublicKey;
  keeper: PublicKey;
  usdcMint: PublicKey;
  usdcDecimals: number;
  bump: number;
}

export interface TokenConfigAccount {
  mint: PublicKey;
  poolToken: PublicKey;
  poolUsdc: PublicKey;
  priceAccount: PublicKey;
  tokenDecimals: number;
  capUsdc: bigint;
  maxPriceAge: bigint;
  bump: number;
}

export interface PriceAccountData {
  mint: PublicKey;
  price: bigint;
  exponent: number;
  publishTime: bigint;
  slot: bigint;
  bump: number;
}

export interface MandateAccount {
  owner: PublicKey;
  ownerToken: PublicKey;
  tokenMint: PublicKey;
  destination: PublicKey;
  amount: bigint;
  stopBps: number;
  liquidityDropBps: number;
  slippageBps: number;
  mandateId: bigint;
  createdAt: bigint;
  expiry: bigint;
  status: MandateStatus;
  usdcOut: bigint;
  exitPrice: bigint;
  exitTime: bigint;
  bump: number;
}

export interface ExitReceipt {
  mandate: PublicKey;
  owner: PublicKey;
  mint: PublicKey;
  amountIn: bigint;
  amountOut: bigint;
  price: bigint;
  triggerPrice: bigint;
  exponent: number;
  publishTime: bigint;
  timestamp: bigint;
}

function hasDiscriminator(data: Buffer, expected: readonly number[]): boolean {
  if (data.length < 8) {
    return false;
  }
  for (let index = 0; index < 8; index += 1) {
    if (data[index] !== expected[index]) {
      return false;
    }
  }
  return true;
}

function requireDiscriminator(data: Buffer, expected: readonly number[], label: string): void {
  if (!hasDiscriminator(data, expected)) {
    throw new Error(`${label} discriminator mismatch: not a ${label} account`);
  }
}

function requireLength(data: Buffer, minimum: number, label: string): void {
  if (data.length < minimum) {
    throw new Error(`${label} is ${data.length} bytes, expected at least ${minimum}`);
  }
}

function reader(data: Buffer) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 8;
  return {
    pubkey(): PublicKey {
      const key = new PublicKey(data.subarray(offset, offset + 32));
      offset += 32;
      return key;
    },
    u64(): bigint {
      const value = view.getBigUint64(offset, true);
      offset += 8;
      return value;
    },
    i64(): bigint {
      const value = view.getBigInt64(offset, true);
      offset += 8;
      return value;
    },
    i32(): number {
      const value = view.getInt32(offset, true);
      offset += 4;
      return value;
    },
    u16(): number {
      const value = view.getUint16(offset, true);
      offset += 2;
      return value;
    },
    u8(): number {
      const value = view.getUint8(offset);
      offset += 1;
      return value;
    },
  };
}

export function decodeGlobalConfig(input: Uint8Array): GlobalConfigAccount {
  const data = Buffer.from(input);
  requireDiscriminator(data, ACCOUNT_DISCRIMINATOR.GlobalConfig, "GlobalConfig");
  requireLength(data, ACCOUNT_SIZE.globalConfig, "GlobalConfig");
  const r = reader(data);
  const admin = r.pubkey();
  const keeper = r.pubkey();
  const usdcMint = r.pubkey();
  const usdcDecimals = r.u8();
  const bump = r.u8();
  return { admin, keeper, usdcMint, usdcDecimals, bump };
}

export function decodeTokenConfig(input: Uint8Array): TokenConfigAccount {
  const data = Buffer.from(input);
  requireDiscriminator(data, ACCOUNT_DISCRIMINATOR.TokenConfig, "TokenConfig");
  requireLength(data, ACCOUNT_SIZE.tokenConfig, "TokenConfig");
  const r = reader(data);
  const mint = r.pubkey();
  const poolToken = r.pubkey();
  const poolUsdc = r.pubkey();
  const priceAccount = r.pubkey();
  const tokenDecimals = r.u8();
  const capUsdc = r.u64();
  const maxPriceAge = r.i64();
  const bump = r.u8();
  return {
    mint,
    poolToken,
    poolUsdc,
    priceAccount,
    tokenDecimals,
    capUsdc,
    maxPriceAge,
    bump,
  };
}

export function decodePriceAccount(input: Uint8Array): PriceAccountData {
  const data = Buffer.from(input);
  requireDiscriminator(data, ACCOUNT_DISCRIMINATOR.PriceAccount, "PriceAccount");
  requireLength(data, ACCOUNT_SIZE.price, "PriceAccount");
  const r = reader(data);
  const mint = r.pubkey();
  const price = r.i64();
  const exponent = r.i32();
  const publishTime = r.i64();
  const slot = r.u64();
  const bump = r.u8();
  return { mint, price, exponent, publishTime, slot, bump };
}

export function decodeMandate(input: Uint8Array): MandateAccount {
  const data = Buffer.from(input);
  requireDiscriminator(data, ACCOUNT_DISCRIMINATOR.Mandate, "Mandate");
  requireLength(data, ACCOUNT_SIZE.mandate, "Mandate");
  const r = reader(data);
  const owner = r.pubkey();
  const ownerToken = r.pubkey();
  const tokenMint = r.pubkey();
  const destination = r.pubkey();
  const amount = r.u64();
  const stopBps = r.u16();
  const liquidityDropBps = r.u16();
  const slippageBps = r.u16();
  const mandateId = r.u64();
  const createdAt = r.i64();
  const expiry = r.i64();
  const statusByte = r.u8();
  const status = STATUS[statusByte];
  if (status === undefined) {
    throw new Error(`Mandate has an unknown status byte: ${statusByte}`);
  }
  const usdcOut = r.u64();
  const exitPrice = r.i64();
  const exitTime = r.i64();
  const bump = r.u8();
  return {
    owner,
    ownerToken,
    tokenMint,
    destination,
    amount,
    stopBps,
    liquidityDropBps,
    slippageBps,
    mandateId,
    createdAt,
    expiry,
    status,
    usdcOut,
    exitPrice,
    exitTime,
    bump,
  };
}

export function parseExitReceipt(logs: readonly string[] | null | undefined): ExitReceipt | null {
  const prefix = "Program data: ";
  for (const line of logs ?? []) {
    if (!line.startsWith(prefix)) {
      continue;
    }
    const bytes = Buffer.from(line.slice(prefix.length), "base64");
    if (!hasDiscriminator(bytes, EVENT_DISCRIMINATOR.ExitExecuted)) {
      continue;
    }
    if (bytes.length < 156) {
      continue;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const mandate = new PublicKey(bytes.subarray(8, 40));
    const owner = new PublicKey(bytes.subarray(40, 72));
    const mint = new PublicKey(bytes.subarray(72, 104));
    const amountIn = view.getBigUint64(104, true);
    const amountOut = view.getBigUint64(112, true);
    const price = view.getBigInt64(120, true);
    const triggerPrice = view.getBigInt64(128, true);
    const exponent = view.getInt32(136, true);
    const publishTime = view.getBigInt64(140, true);
    const timestamp = view.getBigInt64(148, true);
    return {
      mandate,
      owner,
      mint,
      amountIn,
      amountOut,
      price,
      triggerPrice,
      exponent,
      publishTime,
      timestamp,
    };
  }
  return null;
}