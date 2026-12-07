import { Connection, PublicKey } from "@solana/web3.js";

import { decodeConfig, type ConfigAccount } from "../chain/accounts.ts";
import { configPda } from "../chain/pdas.ts";
import { PROGRAM_ID } from "../chain/program.ts";

export const RPC_URL =
  process.env.VAULT_RPC_URL ??
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ??
  "https://api.devnet.solana.com";

let cached: Connection | null = null;

export function connection(): Connection {
  if (cached === null) {
    cached = new Connection(RPC_URL, "confirmed");
  }
  return cached;
}

export function assertDevnet(): void {
  if (/mainnet/i.test(RPC_URL) && process.env.VAULT_ALLOW_MAINNET !== "1") {
    throw new Error("this build is devnet only; refusing a mainnet RPC");
  }
}

export async function readConfig(conn: Connection = connection()): Promise<ConfigAccount> {
  const address = configPda()[0];
  const info = await conn.getAccountInfo(address, "confirmed");
  if (info === null) {
    throw new Error(
      `no Vault config at ${address.toBase58()} on this cluster; run the devnet setup first`,
    );
  }
  if (!info.owner.equals(PROGRAM_ID)) {
    throw new Error(
      `config account ${address.toBase58()} is owned by ${info.owner.toBase58()}, not the Vault program`,
    );
  }
  return decodeConfig(info.data);
}

export function programId(): PublicKey {
  return PROGRAM_ID;
}