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

export interface InitializeConfigArgs {
  tokenMint: PublicKey;
  usdcMint: PublicKey;
  poolToken: PublicKey;
  poolUsdc: PublicKey;
  keeper: PublicKey;
  capAmount: bigint;
  mockRateNumerator: bigint;
  mockRateDenominator: bigint;
}

export interface InitializeConfigAccounts {
  admin: PublicKey;
  config: PublicKey;
  systemProgram?: PublicKey;
}

export function initializeConfigInstruction(
  accounts: InitializeConfigAccounts,
  args: InitializeConfigArgs,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.admin, isSigner: true, isWritable: true },
      { pubkey: accounts.config, isSigner: false, isWritable: true },
      {
        pubkey: accounts.systemProgram ?? SYSTEM_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.initializeConfig, [
      args.tokenMint.toBuffer(),
      args.usdcMint.toBuffer(),
      args.poolToken.toBuffer(),
      args.poolUsdc.toBuffer(),
      args.keeper.toBuffer(),
      u64(args.capAmount),
      u64(args.mockRateNumerator),
      u64(args.mockRateDenominator),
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

export interface ExecuteExitArgs {
  minOut: bigint;
}

export interface ExecuteExitAccounts {
  config: PublicKey;
  mandate: PublicKey;
  owner: PublicKey;
  keeper: PublicKey;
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
      { pubkey: accounts.config, isSigner: false, isWritable: false },
      { pubkey: accounts.mandate, isSigner: false, isWritable: true },
      { pubkey: accounts.owner, isSigner: false, isWritable: false },
      { pubkey: accounts.keeper, isSigner: true, isWritable: false },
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
    data: anchorData(INSTRUCTION_DISCRIMINATOR.executeExit, [u64(args.minOut)]),
  });
}

export interface RevokeAccounts {
  mandate: PublicKey;
  owner: PublicKey;
}

export function revokeInstruction(accounts: RevokeAccounts): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: accounts.mandate, isSigner: false, isWritable: true },
      { pubkey: accounts.owner, isSigner: true, isWritable: false },
    ],
    data: anchorData(INSTRUCTION_DISCRIMINATOR.revoke, []),
  });
}