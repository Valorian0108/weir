import { existsSync, readFileSync } from "node:fs";

import { Keypair } from "@solana/web3.js";

export function walletPath(): string {
  return (
    process.env.VAULT_KEYPAIR_FILE ??
    "\\\\wsl.localhost\\Ubuntu\\home\\user_realz\\krypt-solana\\keys\\owner.json"
  );
}

export function loadWallet(path: string = walletPath()): Keypair {
  if (!existsSync(/* turbopackIgnore: true */ path)) {
    throw new Error(`wallet keyfile not found at ${path}; set VAULT_KEYPAIR_FILE`);
  }
  const raw = JSON.parse(
    readFileSync(/* turbopackIgnore: true */ path, "utf8"),
  ) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}