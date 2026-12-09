import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";

import { guardConnection, guardKeeper, readDevnet } from "./config.ts";

const RATE_PATH = join(process.cwd(), "data", "guard-faucet.json");
const RATE_MS = 60_000;
const MIN_SOL = 0.02 * LAMPORTS_PER_SOL;
const FUND_SOL = 0.05 * LAMPORTS_PER_SOL;
const DECIMALS = 6;

const AMOUNTS: Record<string, bigint> = {
  WIF: 10_000n,
  SOL: 20n,
  BONK: 600_000_000n,
  DOGE: 25_000n,
  PEPE: 300_000_000n,
  DEMO: 1_000n,
};

function readRate(): Record<string, number> {
  if (!existsSync(RATE_PATH)) {
    return {};
  }
  try {
    return JSON.parse(readFileSync(RATE_PATH, "utf8")) as Record<string, number>;
  } catch {
    return {};
  }
}

export interface FaucetResult {
  signatures: string[];
  balances: Record<string, string>;
  solLamports: number;
}

export async function fundGuardWallet(wallet: string): Promise<FaucetResult> {
  if (process.env.VAULT_FAUCET === "0") {
    throw new Error("the devnet faucet is disabled");
  }
  const conn = guardConnection();
  const file = readDevnet();
  const keeper = guardKeeper();
  const owner = new PublicKey(wallet);
  const now = Date.now();
  const rate = readRate();
  if (now - (rate[wallet] ?? 0) < RATE_MS) {
    throw new Error("the faucet was used less than a minute ago");
  }
  rate[wallet] = now;
  writeFileSync(RATE_PATH, `${JSON.stringify(rate, null, 2)}\n`);

  const signatures: string[] = [];
  const solLamports = await conn.getBalance(owner, "confirmed");
  if (solLamports < MIN_SOL) {
    const transaction = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: keeper.publicKey,
        toPubkey: owner,
        lamports: FUND_SOL,
      }),
    );
    const signature = await sendAndConfirmTransaction(conn, transaction, [keeper], {
      commitment: "confirmed",
    });
    signatures.push(signature);
  }

  const balances: Record<string, string> = {};
  for (const token of file.tokens) {
    const mint = new PublicKey(token.mint);
    const ata = await getOrCreateAssociatedTokenAccount(conn, keeper, mint, owner);
    const target = (AMOUNTS[token.symbol] ?? 0n) * 10n ** BigInt(DECIMALS);
    const current = await conn
      .getTokenAccountBalance(ata.address, "confirmed")
      .catch(() => null);
    const balance = current === null ? 0n : BigInt(current.value.amount);
    if (balance < target) {
      const signature = await mintTo(conn, keeper, mint, ata.address, keeper, target - balance);
      signatures.push(signature);
    }
    const final = await conn.getTokenAccountBalance(ata.address, "confirmed");
    balances[token.symbol] = final.value.amount;
  }

  return {
    signatures,
    balances,
    solLamports: await conn.getBalance(owner, "confirmed"),
  };
}