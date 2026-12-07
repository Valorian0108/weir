import { PublicKey } from "@solana/web3.js";

import {
  ACCOUNT_DISCRIMINATOR,
  ACCOUNT_SIZE,
  EVENT_DISCRIMINATOR,
} from "./program.ts";

export type MandateStatus = "active" | "exited" | "revoked";

const STATUS: readonly MandateStatus[] = ["active", "exited", "revoked"];

export interface ConfigAccount {
  admin: PublicKey;
  keeper: PublicKey;
  tokenMint: PublicKey;
  usdcMint: PublicKey;
  poolToken: PublicKey;
  poolUsdc: PublicKey;
  capAmount: bigint;
  mockRateNumerator: bigint;
  mockRateDenominator: bigint;
  bump: number;
}

export interface MandateAccount {
  owner: PublicKey;
  ownerToken: PublicKey;
  tokenMint: PublicKey;
  usdcMint: PublicKey;
  amount: bigint;
  destination: PublicKey;
  stopBps: number;
  liquidityDropBps: number;
  slippageBps: number;
  expiry: bigint;
  createdAt: bigint;
  status: MandateStatus;
  bump: number;
}

export interface ExitReceipt {
  mandate: PublicKey;
  owner: PublicKey;
  amountIn: bigint;
  amountOut: bigint;
  minOut: bigint;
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

export function decodeConfig(input: Uint8Array): ConfigAccount {
  const data = Buffer.from(input);
  if (data.length < 8) {
    throw new Error(`Config is ${data.length} bytes, expected at least 8`);
  }
  requireDiscriminator(data, ACCOUNT_DISCRIMINATOR.Config, "Config");
  requireLength(data, ACCOUNT_SIZE.config, "Config");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 8;
  const pubkey = (): PublicKey => {
    const key = new PublicKey(data.subarray(offset, offset + 32));
    offset += 32;
    return key;
  };
  const admin = pubkey();
  const keeper = pubkey();
  const tokenMint = pubkey();
  const usdcMint = pubkey();
  const poolToken = pubkey();
  const poolUsdc = pubkey();
  const capAmount = view.getBigUint64(offset, true);
  offset += 8;
  const mockRateNumerator = view.getBigUint64(offset, true);
  offset += 8;
  const mockRateDenominator = view.getBigUint64(offset, true);
  offset += 8;
  const bump = view.getUint8(offset);
  return {
    admin,
    keeper,
    tokenMint,
    usdcMint,
    poolToken,
    poolUsdc,
    capAmount,
    mockRateNumerator,
    mockRateDenominator,
    bump,
  };
}

export function decodeMandate(input: Uint8Array): MandateAccount {
  const data = Buffer.from(input);
  if (data.length < 8) {
    throw new Error(`Mandate is ${data.length} bytes, expected at least 8`);
  }
  requireDiscriminator(data, ACCOUNT_DISCRIMINATOR.Mandate, "Mandate");
  requireLength(data, ACCOUNT_SIZE.mandate, "Mandate");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 8;
  const pubkey = (): PublicKey => {
    const key = new PublicKey(data.subarray(offset, offset + 32));
    offset += 32;
    return key;
  };
  const owner = pubkey();
  const ownerToken = pubkey();
  const tokenMint = pubkey();
  const usdcMint = pubkey();
  const amount = view.getBigUint64(offset, true);
  offset += 8;
  const destination = pubkey();
  const stopBps = view.getUint16(offset, true);
  offset += 2;
  const liquidityDropBps = view.getUint16(offset, true);
  offset += 2;
  const slippageBps = view.getUint16(offset, true);
  offset += 2;
  const expiry = view.getBigInt64(offset, true);
  offset += 8;
  const createdAt = view.getBigInt64(offset, true);
  offset += 8;
  const status = STATUS[view.getUint8(offset)];
  if (status === undefined) {
    throw new Error(`Mandate has an unknown status byte at offset ${offset}`);
  }
  const bump = view.getUint8(offset + 1);
  return {
    owner,
    ownerToken,
    tokenMint,
    usdcMint,
    amount,
    destination,
    stopBps,
    liquidityDropBps,
    slippageBps,
    expiry,
    createdAt,
    status,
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
    if (bytes.length < 104) {
      continue;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const mandate = new PublicKey(bytes.subarray(8, 40));
    const owner = new PublicKey(bytes.subarray(40, 72));
    const amountIn = view.getBigUint64(72, true);
    const amountOut = view.getBigUint64(80, true);
    const minOut = view.getBigUint64(88, true);
    const timestamp = view.getBigInt64(96, true);
    return { mandate, owner, amountIn, amountOut, minOut, timestamp };
  }
  return null;
}