import { PublicKey } from "@solana/web3.js";

import { ACCOUNT_DISCRIMINATOR, ACCOUNT_SIZE, EVENT_DISCRIMINATOR, MAX_SAMPLES } from "./program.ts";

export type Source = "pyth" | "dex" | "scripted";
export type Fallback = "dex" | "none";
export type CrossCheck = "pyth" | "dex" | "none";
export type PoolKind = "raydiumAmmV4" | "orcaWhirlpool" | "raydiumClmm";
export type RouteKind = "testPool" | "jupiter";
export type MandateStatus = "active" | "exited" | "revoked" | "expired";

const SOURCE: readonly Source[] = ["pyth", "dex", "scripted"];
const FALLBACK: readonly Fallback[] = ["dex", "none"];
const CROSS_CHECK: readonly CrossCheck[] = ["pyth", "dex", "none"];
const POOL_KIND: readonly PoolKind[] = ["raydiumAmmV4", "orcaWhirlpool", "raydiumClmm"];
const ROUTE: readonly RouteKind[] = ["testPool", "jupiter"];
const STATUS: readonly MandateStatus[] = ["active", "exited", "revoked", "expired"];

export interface GlobalConfigAccount {
  admin: PublicKey;
  treasury: PublicKey;
  usdcMint: PublicKey;
  usdcDecimals: number;
  feeBps: number;
  paused: boolean;
  bump: number;
}

export interface TokenConfigAccount {
  mint: PublicKey;
  tokenDecimals: number;
  primary: Source;
  fallback: Fallback;
  crossCheck: CrossCheck;
  pythFeedId: Uint8Array;
  pythAccount: PublicKey;
  pool: PublicKey;
  poolKind: PoolKind;
  quoteMint: PublicKey;
  quoteDecimals: number;
  maxPriceAge: bigint;
  maxConfBps: number;
  maxDivergenceBps: number;
  depthFloorUsd: bigint;
  twapWindow: number;
  minSamples: number;
  capUsdc: bigint;
  route: RouteKind;
  jupiterProgram: PublicKey;
  testPoolToken: PublicKey;
  testPoolUsdc: PublicKey;
  bump: number;
}

export interface PriceHistoryAccount {
  mint: PublicKey;
  head: number;
  count: number;
  seq: bigint;
  twapUsd: bigint;
  twapAt: bigint;
  twapValid: boolean;
  depthUsd: bigint;
  depthAt: bigint;
  spotUsd: bigint;
  spotAt: bigint;
  bump: number;
  capacity: number;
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
  highTwapUsd: bigint;
  highAt: bigint;
  highDepthUsd: bigint;
  depthHighAt: bigint;
  belowCount: number;
  firstBelowAt: bigint;
  lastBelowAt: bigint;
  depthBelowCount: number;
  firstDepthBelowAt: bigint;
  lastDepthBelowAt: bigint;
  lastSyncAt: bigint;
  lastSyncSeq: bigint;
  sellPriceUsd: bigint;
  exitTwapUsd: bigint;
  usdcOut: bigint;
  feeUsdc: bigint;
  exitTime: bigint;
  bump: number;
}

export interface ExitReceipt {
  mandate: PublicKey;
  owner: PublicKey;
  mint: PublicKey;
  amountIn: bigint;
  grossUsdc: bigint;
  feeUsdc: bigint;
  netUsdc: bigint;
  highTwapUsd: bigint;
  sellPriceUsd: bigint;
  twapUsd: bigint;
  depthUsd: bigint;
  trigger: number;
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
    raw(length: number): Uint8Array {
      const value = data.subarray(offset, offset + length);
      offset += length;
      return new Uint8Array(value);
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
    u32(): number {
      const value = view.getUint32(offset, true);
      offset += 4;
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

function enumAt<T extends string>(values: readonly T[], index: number, label: string): T {
  const value = values[index];
  if (value === undefined) {
    throw new Error(`${label} has an unknown variant: ${index}`);
  }
  return value;
}

export function decodeGlobalConfig(input: Uint8Array): GlobalConfigAccount {
  const data = Buffer.from(input);
  requireDiscriminator(data, ACCOUNT_DISCRIMINATOR.GlobalConfig, "GlobalConfig");
  requireLength(data, ACCOUNT_SIZE.globalConfig, "GlobalConfig");
  const r = reader(data);
  return {
    admin: r.pubkey(),
    treasury: r.pubkey(),
    usdcMint: r.pubkey(),
    usdcDecimals: r.u8(),
    feeBps: r.u16(),
    paused: r.u8() !== 0,
    bump: r.u8(),
  };
}

export function decodeTokenConfig(input: Uint8Array): TokenConfigAccount {
  const data = Buffer.from(input);
  requireDiscriminator(data, ACCOUNT_DISCRIMINATOR.TokenConfig, "TokenConfig");
  requireLength(data, ACCOUNT_SIZE.tokenConfig, "TokenConfig");
  const r = reader(data);
  return {
    mint: r.pubkey(),
    tokenDecimals: r.u8(),
    primary: enumAt(SOURCE, r.u8(), "Source"),
    fallback: enumAt(FALLBACK, r.u8(), "Fallback"),
    crossCheck: enumAt(CROSS_CHECK, r.u8(), "CrossCheck"),
    pythFeedId: r.raw(32),
    pythAccount: r.pubkey(),
    pool: r.pubkey(),
    poolKind: enumAt(POOL_KIND, r.u8(), "PoolKind"),
    quoteMint: r.pubkey(),
    quoteDecimals: r.u8(),
    maxPriceAge: r.i64(),
    maxConfBps: r.u16(),
    maxDivergenceBps: r.u16(),
    depthFloorUsd: r.u64(),
    twapWindow: r.u32(),
    minSamples: r.u8(),
    capUsdc: r.u64(),
    route: enumAt(ROUTE, r.u8(), "RouteKind"),
    jupiterProgram: r.pubkey(),
    testPoolToken: r.pubkey(),
    testPoolUsdc: r.pubkey(),
    bump: r.u8(),
  };
}

export function decodePriceHistory(input: Uint8Array): PriceHistoryAccount {
  const data = Buffer.from(input);
  requireDiscriminator(data, ACCOUNT_DISCRIMINATOR.PriceHistory, "PriceHistory");
  requireLength(data, ACCOUNT_SIZE.priceHistory, "PriceHistory");
  const r = reader(data);
  const mint = r.pubkey();
  const head = data[8 + 32 + MAX_SAMPLES * 48];
  const count = data[8 + 32 + MAX_SAMPLES * 48 + 1];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const sampleSize = 48;
  const samplesStart = 8 + 32;
  const tail = samplesStart + MAX_SAMPLES * sampleSize;
  return {
    mint,
    head,
    count,
    seq: view.getBigUint64(tail + 8, true),
    twapUsd: view.getBigUint64(tail + 16, true),
    twapAt: view.getBigInt64(tail + 24, true),
    twapValid: data[tail + 32] !== 0,
    depthUsd: view.getBigUint64(tail + 40, true),
    depthAt: view.getBigInt64(tail + 48, true),
    spotUsd: view.getBigUint64(tail + 56, true),
    spotAt: view.getBigInt64(tail + 64, true),
    bump: data[tail + 72],
    capacity: MAX_SAMPLES,
  };
}

export function decodeMandate(input: Uint8Array): MandateAccount {
  const data = Buffer.from(input);
  requireDiscriminator(data, ACCOUNT_DISCRIMINATOR.Mandate, "Mandate");
  requireLength(data, ACCOUNT_SIZE.mandate, "Mandate");
  const r = reader(data);
  return {
    owner: r.pubkey(),
    ownerToken: r.pubkey(),
    tokenMint: r.pubkey(),
    destination: r.pubkey(),
    amount: r.u64(),
    stopBps: r.u16(),
    liquidityDropBps: r.u16(),
    slippageBps: r.u16(),
    mandateId: r.u64(),
    createdAt: r.i64(),
    expiry: r.i64(),
    status: enumAt(STATUS, r.u8(), "MandateStatus"),
    highTwapUsd: r.u64(),
    highAt: r.i64(),
    highDepthUsd: r.u64(),
    depthHighAt: r.i64(),
    belowCount: r.u8(),
    firstBelowAt: r.i64(),
    lastBelowAt: r.i64(),
    depthBelowCount: r.u8(),
    firstDepthBelowAt: r.i64(),
    lastDepthBelowAt: r.i64(),
    lastSyncAt: r.i64(),
    lastSyncSeq: r.u64(),
    sellPriceUsd: r.u64(),
    exitTwapUsd: r.u64(),
    usdcOut: r.u64(),
    feeUsdc: r.u64(),
    exitTime: r.i64(),
    bump: r.u8(),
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
    if (bytes.length < 177) {
      continue;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
      mandate: new PublicKey(bytes.subarray(8, 40)),
      owner: new PublicKey(bytes.subarray(40, 72)),
      mint: new PublicKey(bytes.subarray(72, 104)),
      amountIn: view.getBigUint64(104, true),
      grossUsdc: view.getBigUint64(112, true),
      feeUsdc: view.getBigUint64(120, true),
      netUsdc: view.getBigUint64(128, true),
      highTwapUsd: view.getBigUint64(136, true),
      sellPriceUsd: view.getBigUint64(144, true),
      twapUsd: view.getBigUint64(152, true),
      depthUsd: view.getBigUint64(160, true),
      trigger: bytes[168],
      timestamp: view.getBigInt64(169, true),
    };
  }
  return null;
}