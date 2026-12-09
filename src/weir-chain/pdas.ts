import { PublicKey } from "@solana/web3.js";

import { PROGRAM_ID, SEED } from "./program.ts";

export function globalConfigPda(programId: PublicKey = PROGRAM_ID): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEED.global], programId);
}

export function tokenConfigPda(
  mint: PublicKey,
  programId: PublicKey = PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEED.token, mint.toBuffer()], programId);
}

export function historyPda(
  mint: PublicKey,
  programId: PublicKey = PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEED.history, mint.toBuffer()], programId);
}

export function mandatePda(
  owner: PublicKey,
  tokenMint: PublicKey,
  programId: PublicKey = PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [SEED.mandate, owner.toBuffer(), tokenMint.toBuffer()],
    programId,
  );
}

export function authorityPda(
  mandate: PublicKey,
  programId: PublicKey = PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEED.authority, mandate.toBuffer()], programId);
}

export function poolTokenPda(
  mint: PublicKey,
  programId: PublicKey = PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEED.poolToken, mint.toBuffer()], programId);
}

export function poolUsdcPda(
  mint: PublicKey,
  programId: PublicKey = PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEED.poolUsdc, mint.toBuffer()], programId);
}