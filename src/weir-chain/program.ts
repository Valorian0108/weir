import { PublicKey } from "@solana/web3.js";

// The hardened program. The old `5cEnq...` guard proof stays untouched.
export const PROGRAM_ID = new PublicKey("FptVPSoCZAes8hqZxa7bjByth7NvPoXkQzeCSqViYR5H");

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const SYSTEM_PROGRAM_ID = new PublicKey("11111111111111111111111111111111");
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);
export const JUPITER_PROGRAM_ID = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");

export const SEED = {
  global: Buffer.from("global"),
  token: Buffer.from("token"),
  history: Buffer.from("history"),
  mandate: Buffer.from("mandate"),
  authority: Buffer.from("authority"),
  poolToken: Buffer.from("pool_token"),
  poolUsdc: Buffer.from("pool_usdc"),
} as const;

export const INSTRUCTION_DISCRIMINATOR = {
  initializeGlobalConfig: [113, 216, 122, 131, 225, 209, 22, 55],
  initializeTokenConfig: [60, 14, 114, 86, 25, 84, 93, 149],
  createMandate: [230, 170, 158, 68, 33, 169, 16, 158],
  observePrice: [147, 178, 4, 21, 14, 213, 81, 159],
  syncMandates: [118, 141, 72, 175, 158, 172, 3, 126],
  executeExit: [130, 90, 198, 58, 73, 242, 0, 236],
  revoke: [170, 23, 31, 34, 133, 173, 93, 242],
  expire: [243, 83, 205, 58, 57, 201, 247, 146],
  closeMandate: [117, 87, 189, 5, 254, 125, 248, 180],
} as const;

export const ACCOUNT_DISCRIMINATOR = {
  GlobalConfig: [149, 8, 156, 202, 160, 252, 176, 217],
  TokenConfig: [92, 73, 255, 43, 107, 51, 117, 101],
  PriceHistory: [38, 241, 40, 19, 42, 228, 93, 152],
  Mandate: [113, 216, 98, 159, 185, 63, 55, 18],
} as const;

export const EVENT_DISCRIMINATOR = {
  ExitExecuted: [12, 141, 99, 213, 123, 204, 194, 140],
} as const;

// 8 discriminator bytes plus the Borsh or zero-copy fields.
export const ACCOUNT_SIZE = {
  globalConfig: 109,
  tokenConfig: 305,
  priceHistory: 1656,
  mandate: 298,
} as const;

export const BPS_DENOMINATOR = 10_000;
export const PRICE_DECIMALS = 9;
export const MAX_SAMPLES = 32;
export const MAX_PRICE_AGE_LIMIT = 600;
export const MIN_DEPTH_FLOOR_USD = 1_000n * 1_000_000_000n;