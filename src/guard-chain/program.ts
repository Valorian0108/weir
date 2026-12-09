import { PublicKey } from "@solana/web3.js";

// The new multi-token program. The old single-token proof stays at DabC... and
// the old client in src/chain is untouched. The tests re-derive every byte here
// from target/idl/guard.json.
export const PROGRAM_ID = new PublicKey("5cEnqoHFQU4FDKP5hUnqhAJDXFZ5SxW9qBYfFKBjRSqG");

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const SYSTEM_PROGRAM_ID = new PublicKey("11111111111111111111111111111111");
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);

export const SEED = {
  global: Buffer.from("global"),
  token: Buffer.from("token"),
  price: Buffer.from("price"),
  mandate: Buffer.from("mandate"),
  authority: Buffer.from("authority"),
  poolToken: Buffer.from("pool_token"),
  poolUsdc: Buffer.from("pool_usdc"),
} as const;

export const INSTRUCTION_DISCRIMINATOR = {
  initializeGlobalConfig: [113, 216, 122, 131, 225, 209, 22, 55],
  initializeTokenConfig: [60, 14, 114, 86, 25, 84, 93, 149],
  createMandate: [230, 170, 158, 68, 33, 169, 16, 158],
  updatePrice: [61, 34, 117, 155, 75, 34, 123, 208],
  executeExit: [130, 90, 198, 58, 73, 242, 0, 236],
  revoke: [170, 23, 31, 34, 133, 173, 93, 242],
  closeMandate: [117, 87, 189, 5, 254, 125, 248, 180],
} as const;

export const ACCOUNT_DISCRIMINATOR = {
  GlobalConfig: [149, 8, 156, 202, 160, 252, 176, 217],
  TokenConfig: [92, 73, 255, 43, 107, 51, 117, 101],
  PriceAccount: [85, 228, 226, 113, 218, 91, 116, 92],
  Mandate: [113, 216, 98, 159, 185, 63, 55, 18],
} as const;

export const EVENT_DISCRIMINATOR = {
  ExitExecuted: [12, 141, 99, 213, 123, 204, 194, 140],
  PriceUpdated: [154, 72, 87, 150, 246, 230, 23, 217],
} as const;

// 8 discriminator bytes plus the fields in programs/guard/src/state.rs.
export const ACCOUNT_SIZE = {
  globalConfig: 106,
  tokenConfig: 154,
  price: 69,
  mandate: 200,
} as const;

export const BPS_DENOMINATOR = 10_000;
export const MAX_CREATE_PRICE_AGE = 300;