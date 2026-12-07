import { PublicKey } from "@solana/web3.js";

import { PROGRAM_ID, SEED } from "./program.ts";

export function configPda(programId: PublicKey = PROGRAM_ID): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEED.config], programId);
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