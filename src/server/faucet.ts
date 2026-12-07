import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import { getMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";

import { VaultClient } from "../chain/client.ts";
import { assertDevnet, connection, readConfig } from "./config.ts";

const TOP_UP_TOKENS = 5_000n;
const MIN_SOL = 0.02 * LAMPORTS_PER_SOL;
const FUND_SOL = 0.05 * LAMPORTS_PER_SOL;

export interface FaucetResult {
  signatures: string[];
  tokenBalance: string;
  solLamports: number;
}

export async function fundWallet(wallet: string, keeper: Keypair): Promise<FaucetResult> {
  assertDevnet();
  if (process.env.VAULT_FAUCET === "0") {
    throw new Error("the devnet faucet is disabled");
  }

  const conn: Connection = connection();
  const config = await readConfig(conn);
  const owner = new PublicKey(wallet);
  const signatures: string[] = [];

  const solLamports = await conn.getBalance(owner, "confirmed");
  if (solLamports < MIN_SOL) {
    const signature = await new VaultClient(conn, keeper).send([
      SystemProgram.transfer({
        fromPubkey: keeper.publicKey,
        toPubkey: owner,
        lamports: FUND_SOL,
      }),
    ]);
    signatures.push(signature);
  }

  const ata = await getOrCreateAssociatedTokenAccount(
    conn,
    keeper,
    config.tokenMint,
    owner,
  );
  const mint = await getMint(conn, config.tokenMint, "confirmed");
  const target = TOP_UP_TOKENS * 10n ** BigInt(mint.decimals);
  const current = await conn.getTokenAccountBalance(ata.address, "confirmed");
  const balance = BigInt(current.value.amount);

  if (balance < target) {
    const signature = await mintTo(
      conn,
      keeper,
      config.tokenMint,
      ata.address,
      keeper,
      target - balance,
    );
    signatures.push(signature);
  }

  const final = await conn.getTokenAccountBalance(ata.address, "confirmed");
  return {
    signatures,
    tokenBalance: final.value.amount,
    solLamports: await conn.getBalance(owner, "confirmed"),
  };
}