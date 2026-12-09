import { PublicKey, TransactionInstruction } from "@solana/web3.js";

import type { CrossCheck, Fallback, PoolKind, RouteKind, Source } from "./accounts.ts";
import {
  INSTRUCTION_DISCRIMINATOR,
  PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "./program.ts";

const SOURCE_INDEX: Record<Source, number> = { pyth: 0, dex: 1, scripted: 2 };
const FALLBACK_INDEX: Record<Fallback, number> = { dex: 0, none: 1 };
const CROSS_CHECK_INDEX: Record<CrossCheck, number> = { pyth: 0, dex: 1, none: 2 };
const POOL_KIND_INDEX: Record<PoolKind, number> = {
  raydiumAmmV4: 0,
  orcaWhirlpool: 1,
  raydiumClmm: 2,
};
const ROUTE_INDEX: Record<RouteKind, number> = { testPool: 0, jupiter: 1 };

function u8(value: number): Buffer {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new Error(`u8 out of range: ${value}`);
  }
  return Buffer.from([value]);
}

function u16(value: number): Buffer {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new Error(`u16 out of range: ${value}`);
  }
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value);
  return buffer;
}

function u32(value: number): Buffer {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new Error(`u32 out of range: ${value}`);
  }
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value);
  return buffer;
}

function u64(value: bigint): Buffer {
  if (value < 0n || value > 0xffff_ffff_ffff_ffffn) {
    throw new Error(`u64 out of range: ${value}`);
  }
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(value);
  return buffer;
}

function i64(value: bigint): Buffer {
  const minimum = -0x8000_0000_0000_0000n;
  const maximum = 0x7fff_ffff_ffff_ffffn;
  if (value < minimum || value > maximum) {
    throw new Error(`i64 out of range: ${value}`);
  }
  const buffer = Buffer.alloc(8);
  buffer.writeBigInt64LE(value);
  return buffer;
}

function vecU8(value: Uint8Array): Buffer {
  return Buffer.concat([u32(value.length), Buffer.from(value)]);
}

function anchorData(discriminator: readonly number[], parts: readonly Buffer[]): Buffer {
  return Buffer.concat([Buffer.from(discriminator), ...parts]);
}

export interface InitializeGlobalConfigAccounts {
  admin: PublicKey;
  config: PublicKey;
  usdcMint: PublicKey;
  treasury: PublicKey;
  systemProgram?: PublicKey;
}

export function initializeGlobalConfigInstruction(
  accounts: InitializeGlobalConfigAccounts,
  feeBps: number,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.admin, isSigner: true, isWritable: true },
      { pubkey: accounts.config, isSigner: false, isWritable: true },
      { pubkey: accounts.usdcMint, isSigner: false, isWritable: false },
      { pubkey: accounts.treasury, isSigner: false, isWritable: false },
      {
        pubkey: accounts.systemProgram ?? SYSTEM_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.initializeGlobalConfig, [
      accounts.treasury.toBuffer(),
      u16(feeBps),
    ]),
  });
}

export interface TokenParamsInput {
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
}

export function encodeTokenParams(params: TokenParamsInput): Buffer {
  if (params.pythFeedId.length !== 32) {
    throw new Error(`pythFeedId must be 32 bytes, got ${params.pythFeedId.length}`);
  }
  return Buffer.concat([
    u8(SOURCE_INDEX[params.primary]),
    u8(FALLBACK_INDEX[params.fallback]),
    u8(CROSS_CHECK_INDEX[params.crossCheck]),
    Buffer.from(params.pythFeedId),
    params.pythAccount.toBuffer(),
    params.pool.toBuffer(),
    u8(POOL_KIND_INDEX[params.poolKind]),
    params.quoteMint.toBuffer(),
    u8(params.quoteDecimals),
    i64(params.maxPriceAge),
    u16(params.maxConfBps),
    u16(params.maxDivergenceBps),
    u64(params.depthFloorUsd),
    u32(params.twapWindow),
    u8(params.minSamples),
    u64(params.capUsdc),
    u8(ROUTE_INDEX[params.route]),
    params.jupiterProgram.toBuffer(),
  ]);
}

export interface InitializeTokenConfigAccounts {
  admin: PublicKey;
  config: PublicKey;
  mint: PublicKey;
  usdcMint: PublicKey;
  tokenConfig: PublicKey;
  history: PublicKey;
  testPoolToken: PublicKey;
  testPoolUsdc: PublicKey;
  tokenProgram?: PublicKey;
  systemProgram?: PublicKey;
}

export function initializeTokenConfigInstruction(
  accounts: InitializeTokenConfigAccounts,
  params: TokenParamsInput,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.admin, isSigner: true, isWritable: true },
      { pubkey: accounts.config, isSigner: false, isWritable: false },
      { pubkey: accounts.mint, isSigner: false, isWritable: false },
      { pubkey: accounts.usdcMint, isSigner: false, isWritable: false },
      { pubkey: accounts.tokenConfig, isSigner: false, isWritable: true },
      { pubkey: accounts.history, isSigner: false, isWritable: true },
      { pubkey: accounts.testPoolToken, isSigner: false, isWritable: true },
      { pubkey: accounts.testPoolUsdc, isSigner: false, isWritable: true },
      {
        pubkey: accounts.tokenProgram ?? TOKEN_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: accounts.systemProgram ?? SYSTEM_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.initializeTokenConfig, [encodeTokenParams(params)]),
  });
}

export interface CreateMandateArgs {
  amount: bigint;
  stopBps: number;
  liquidityDropBps: number;
  slippageBps: number;
  expiry: bigint;
}

export interface CreateMandateAccounts {
  owner: PublicKey;
  config: PublicKey;
  mint: PublicKey;
  tokenConfig: PublicKey;
  history: PublicKey;
  mandate: PublicKey;
  authority: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
  tokenProgram?: PublicKey;
  systemProgram?: PublicKey;
}

export function createMandateInstruction(
  accounts: CreateMandateAccounts,
  args: CreateMandateArgs,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.owner, isSigner: true, isWritable: true },
      { pubkey: accounts.config, isSigner: false, isWritable: false },
      { pubkey: accounts.mint, isSigner: false, isWritable: false },
      { pubkey: accounts.tokenConfig, isSigner: false, isWritable: false },
      { pubkey: accounts.history, isSigner: false, isWritable: false },
      { pubkey: accounts.mandate, isSigner: false, isWritable: true },
      { pubkey: accounts.authority, isSigner: false, isWritable: false },
      { pubkey: accounts.ownerToken, isSigner: false, isWritable: false },
      { pubkey: accounts.destination, isSigner: false, isWritable: false },
      {
        pubkey: accounts.tokenProgram ?? TOKEN_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: accounts.systemProgram ?? SYSTEM_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.createMandate, [
      u64(args.amount),
      u16(args.stopBps),
      u16(args.liquidityDropBps),
      u16(args.slippageBps),
      i64(args.expiry),
    ]),
  });
}

export interface ObservePriceAccounts {
  payer: PublicKey;
  config: PublicKey;
  tokenConfig: PublicKey;
  history: PublicKey;
}

export function observePriceInstruction(
  accounts: ObservePriceAccounts,
  scriptedPriceUsd: bigint,
  scriptedDepthUsd: bigint,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.payer, isSigner: true, isWritable: true },
      { pubkey: accounts.config, isSigner: false, isWritable: false },
      { pubkey: accounts.tokenConfig, isSigner: false, isWritable: false },
      { pubkey: accounts.history, isSigner: false, isWritable: true },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.observePrice, [
      u64(scriptedPriceUsd),
      u64(scriptedDepthUsd),
    ]),
  });
}

export interface SyncMandatesAccounts {
  payer: PublicKey;
  config: PublicKey;
  tokenConfig: PublicKey;
  history: PublicKey;
}

export function syncMandatesInstruction(
  accounts: SyncMandatesAccounts,
  mandates: PublicKey[],
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.payer, isSigner: true, isWritable: true },
      { pubkey: accounts.config, isSigner: false, isWritable: false },
      { pubkey: accounts.tokenConfig, isSigner: false, isWritable: false },
      { pubkey: accounts.history, isSigner: false, isWritable: false },
      ...mandates.map((mandate) => ({
        pubkey: mandate,
        isSigner: false,
        isWritable: true,
      })),
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.syncMandates, []),
  });
}

export interface ExecuteExitAccounts {
  caller: PublicKey;
  config: PublicKey;
  tokenConfig: PublicKey;
  history: PublicKey;
  mandate: PublicKey;
  owner: PublicKey;
  authority: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
  testPoolToken: PublicKey;
  testPoolUsdc: PublicKey;
  treasury: PublicKey;
  tokenProgram?: PublicKey;
}

export interface ExecuteExitArgs {
  mandateId: bigint;
  quotedUsdcOut: bigint;
  trigger: number;
  routeData: Uint8Array;
}

export interface RouteAccountMeta {
  pubkey: PublicKey;
  isSigner: boolean;
  isWritable: boolean;
}

export function executeExitInstruction(
  accounts: ExecuteExitAccounts,
  args: ExecuteExitArgs,
  remaining: readonly RouteAccountMeta[] = [],
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.caller, isSigner: true, isWritable: true },
      { pubkey: accounts.config, isSigner: false, isWritable: false },
      { pubkey: accounts.tokenConfig, isSigner: false, isWritable: false },
      { pubkey: accounts.history, isSigner: false, isWritable: false },
      { pubkey: accounts.mandate, isSigner: false, isWritable: true },
      { pubkey: accounts.owner, isSigner: false, isWritable: false },
      { pubkey: accounts.authority, isSigner: false, isWritable: false },
      { pubkey: accounts.ownerToken, isSigner: false, isWritable: true },
      { pubkey: accounts.destination, isSigner: false, isWritable: true },
      { pubkey: accounts.testPoolToken, isSigner: false, isWritable: true },
      { pubkey: accounts.testPoolUsdc, isSigner: false, isWritable: true },
      { pubkey: accounts.treasury, isSigner: false, isWritable: true },
      {
        pubkey: accounts.tokenProgram ?? TOKEN_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      ...remaining.map((account) => ({
        pubkey: account.pubkey,
        isSigner: account.isSigner,
        isWritable: account.isWritable,
      })),
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.executeExit, [
      u64(args.mandateId),
      u64(args.quotedUsdcOut),
      u8(args.trigger),
      vecU8(args.routeData),
    ]),
  });
}

export interface RevokeAccounts {
  owner: PublicKey;
  mandate: PublicKey;
  ownerToken: PublicKey;
  tokenProgram?: PublicKey;
}

export function revokeInstruction(accounts: RevokeAccounts): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.owner, isSigner: true, isWritable: true },
      { pubkey: accounts.mandate, isSigner: false, isWritable: true },
      { pubkey: accounts.ownerToken, isSigner: false, isWritable: true },
      {
        pubkey: accounts.tokenProgram ?? TOKEN_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.revoke, []),
  });
}

export interface ExpireAccounts {
  caller: PublicKey;
  mandate: PublicKey;
}

export function expireInstruction(accounts: ExpireAccounts): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.caller, isSigner: true, isWritable: true },
      { pubkey: accounts.mandate, isSigner: false, isWritable: true },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.expire, []),
  });
}

export interface CloseMandateAccounts {
  owner: PublicKey;
  mandate: PublicKey;
  ownerToken: PublicKey;
  tokenProgram?: PublicKey;
}

export function closeMandateInstruction(
  accounts: CloseMandateAccounts,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.owner, isSigner: true, isWritable: true },
      { pubkey: accounts.mandate, isSigner: false, isWritable: true },
      { pubkey: accounts.ownerToken, isSigner: false, isWritable: true },
      {
        pubkey: accounts.tokenProgram ?? TOKEN_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.closeMandate, []),
  });
}