import { PublicKey } from "@solana/web3.js";

// Program facts are pinned here so the client works without reading the IDL at
// runtime. tests/chain.test.ts proves every byte below still matches
// idl/vault.json and the hash Anchor uses to derive it.
export const PROGRAM_ID = new PublicKey("DabC6gdyG8uQokigNeu9DrdwPUxENJryQBwqN8UTzdbp");

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const SYSTEM_PROGRAM_ID = new PublicKey("11111111111111111111111111111111");

export const SEED = {
  config: Buffer.from("config"),
  mandate: Buffer.from("mandate"),
  authority: Buffer.from("authority"),
} as const;

export const INSTRUCTION_DISCRIMINATOR = {
  initializeConfig: [208, 127, 21, 1, 194, 190, 196, 70],
  createMandate: [230, 170, 158, 68, 33, 169, 16, 158],
  executeExit: [130, 90, 198, 58, 73, 242, 0, 236],
  revoke: [170, 23, 31, 34, 133, 173, 93, 242],
} as const;

export const ACCOUNT_DISCRIMINATOR = {
  Config: [155, 12, 170, 224, 30, 250, 204, 130],
  Mandate: [113, 216, 98, 159, 185, 63, 55, 18],
} as const;

export const EVENT_DISCRIMINATOR = {
  ExitExecuted: [12, 141, 99, 213, 123, 204, 194, 140],
} as const;

// 8 discriminator bytes plus the fields in state.rs.
export const ACCOUNT_SIZE = {
  config: 225,
  mandate: 200,
} as const;

export const BPS_DENOMINATOR = 10_000;