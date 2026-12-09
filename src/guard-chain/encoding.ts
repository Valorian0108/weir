import { PublicKey, TransactionInstruction } from "@solana/web3.js";

import {
  INSTRUCTION_DISCRIMINATOR,
  PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "./program.ts";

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

function i32(value: number): Buffer {
  if (!Number.isInteger(value) || value < -0x8000_0000 || value > 0x7fff_ffff) {
    throw new Error(`i32 out of range: ${value}`);
  }
  const buffer = Buffer.alloc(4);
  buffer.writeInt32LE(value);
  return buffer;
}

function u16(value: number): Buffer {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new Error(`u16 out of range: ${value}`);
  }
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value);
  return buffer;
}

function anchorData(discriminator: readonly number[], parts: readonly Buffer[]): Buffer {
  return Buffer.concat([Buffer.from(discriminator), ...parts]);
}

export interface InitializeGlobalConfigAccounts {
  admin: PublicKey;
  config: PublicKey;
  usdcMint: PublicKey;
  systemProgram?: PublicKey;
}

export function initializeGlobalConfigInstruction(
  accounts: InitializeGlobalConfigAccounts,
  keeper: PublicKey,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.admin, isSigner: true, isWritable: true },
      { pubkey: accounts.config, isSigner: false, isWritable: true },
      { pubkey: accounts.usdcMint, isSigner: false, isWritable: false },
      {
        pubkey: accounts.systemProgram ?? SYSTEM_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.initializeGlobalConfig, [keeper.toBuffer()]),
  });
}

export interface InitializeTokenConfigArgs {
  capUsdc: bigint;
  maxPriceAge: bigint;
}

export interface InitializeTokenConfigAccounts {
  admin: PublicKey;
  config: PublicKey;
  mint: PublicKey;
  usdcMint: PublicKey;
  tokenConfig: PublicKey;
  price: PublicKey;
  poolToken: PublicKey;
  poolUsdc: PublicKey;
  tokenProgram?: PublicKey;
  systemProgram?: PublicKey;
}

export function initializeTokenConfigInstruction(
  accounts: InitializeTokenConfigAccounts,
  args: InitializeTokenConfigArgs,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.admin, isSigner: true, isWritable: true },
      { pubkey: accounts.config, isSigner: false, isWritable: false },
      { pubkey: accounts.mint, isSigner: false, isWritable: false },
      { pubkey: accounts.usdcMint, isSigner: false, isWritable: false },
      { pubkey: accounts.tokenConfig, isSigner: false, isWritable: true },
      { pubkey: accounts.price, isSigner: false, isWritable: true },
      { pubkey: accounts.poolToken, isSigner: false, isWritable: true },
      { pubkey: accounts.poolUsdc, isSigner: false, isWritable: true },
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
    data: anchorData(INSTRUCTION_DISCRIMINATOR.initializeTokenConfig, [
      u64(args.capUsdc),
      i64(args.maxPriceAge),
    ]),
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
  price: PublicKey;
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
      { pubkey: accounts.price, isSigner: false, isWritable: false },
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

export interface UpdatePriceArgs {
  price: bigint;
  exponent: number;
  publishTime: bigint;
}

export interface UpdatePriceAccounts {
  keeper: PublicKey;
  config: PublicKey;
  tokenConfig: PublicKey;
  price: PublicKey;
}

export function updatePriceInstruction(
  accounts: UpdatePriceAccounts,
  args: UpdatePriceArgs,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.keeper, isSigner: true, isWritable: false },
      { pubkey: accounts.config, isSigner: false, isWritable: false },
      { pubkey: accounts.tokenConfig, isSigner: false, isWritable: false },
      { pubkey: accounts.price, isSigner: false, isWritable: true },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.updatePrice, [
      i64(args.price),
      i32(args.exponent),
      i64(args.publishTime),
    ]),
  });
}

export interface ExecuteExitArgs {
  mandateId: bigint;
  quotedUsdcOut: bigint;
  triggerPrice: bigint;
}

export interface ExecuteExitAccounts {
  keeper: PublicKey;
  config: PublicKey;
  tokenConfig: PublicKey;
  price: PublicKey;
  mandate: PublicKey;
  owner: PublicKey;
  authority: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
  poolToken: PublicKey;
  poolUsdc: PublicKey;
  tokenProgram?: PublicKey;
}

export function executeExitInstruction(
  accounts: ExecuteExitAccounts,
  args: ExecuteExitArgs,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.keeper, isSigner: true, isWritable: false },
      { pubkey: accounts.config, isSigner: false, isWritable: false },
      { pubkey: accounts.tokenConfig, isSigner: false, isWritable: false },
      { pubkey: accounts.price, isSigner: false, isWritable: false },
      { pubkey: accounts.mandate, isSigner: false, isWritable: true },
      { pubkey: accounts.owner, isSigner: false, isWritable: false },
      { pubkey: accounts.authority, isSigner: false, isWritable: false },
      { pubkey: accounts.ownerToken, isSigner: false, isWritable: true },
      { pubkey: accounts.destination, isSigner: false, isWritable: true },
      { pubkey: accounts.poolToken, isSigner: false, isWritable: true },
      { pubkey: accounts.poolUsdc, isSigner: false, isWritable: true },
      {
        pubkey: accounts.tokenProgram ?? TOKEN_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.executeExit, [
      u64(args.mandateId),
      u64(args.quotedUsdcOut),
      i64(args.triggerPrice),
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

export interface CloseMandateAccounts {
  owner: PublicKey;
  mandate: PublicKey;
}

export function closeMandateInstruction(
  accounts: CloseMandateAccounts,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.owner, isSigner: true, isWritable: true },
      { pubkey: accounts.mandate, isSigner: false, isWritable: true },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.closeMandate, []),
  });
}