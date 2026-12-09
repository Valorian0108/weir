import { readFileSync } from "node:fs";

import { Keypair } from "@solana/web3.js";

export function loadKeypair(): Keypair {
  const inline = process.env.VAULT_KEYPAIR_JSON?.trim();
  if (inline) {
    const secret = JSON.parse(inline) as number[];
    return Keypair.fromSecretKey(Uint8Array.from(secret));
  }
  const path = process.env.VAULT_KEYPAIR_FILE?.trim();
  if (!path) {
    throw new Error("Set VAULT_KEYPAIR_FILE or VAULT_KEYPAIR_JSON in .env");
  }
  const secret = JSON.parse(readFileSync(path, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

export function rpcUrl(): string {
  const url = process.env.VAULT_RPC_URL?.trim();
  if (!url) {
    throw new Error("Set VAULT_RPC_URL in .env");
  }
  if (!/devnet|localhost|127\.0\.0\.1/.test(url)) {
    throw new Error("The devnet commands refuse a non-devnet RPC");
  }
  return url;
}