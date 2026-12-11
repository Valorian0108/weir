import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";

import { loadKeypair } from "../src/cli/env.ts";
import { WeirClient } from "../src/weir-chain/client.ts";
import { loadWeirDevnetFile } from "../src/weir-chain/devnet.ts";
import { connection } from "../src/server/config.ts";

const host = process.env.WEIR_HOST ?? "https://weir-production.up.railway.app";
const symbol = process.argv[2] ?? "DEMO";
const amount = process.argv[3] ?? "400";
const walletPath = "data/test-wallet.json";
const file = loadWeirDevnetFile();
const token = file.tokens.find((entry) => entry.symbol === symbol);
if (token === undefined) {
  throw new Error(`unknown token ${symbol}`);
}
const conn = connection();
const admin = loadKeypair();
const test = existsSync(walletPath)
  ? Keypair.fromSecretKey(new Uint8Array(JSON.parse(readFileSync(walletPath, "utf8"))))
  : Keypair.generate();
if (!existsSync(walletPath)) {
  writeFileSync(walletPath, JSON.stringify(Array.from(test.secretKey)));
  console.log("test wallet created", test.publicKey.toBase58());
}
const mint = new PublicKey(token.mint);
const client = new WeirClient(conn, test);

const balance = await conn.getBalance(test.publicKey, "confirmed");
if (balance < 20_000_000) {
  const transaction = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: admin.publicKey,
      toPubkey: test.publicKey,
      lamports: 50_000_000 - balance,
    }),
  );
  const signature = await conn.sendTransaction(transaction, [admin], {
    skipPreflight: false,
    preflightCommitment: "confirmed",
  });
  await conn.confirmTransaction(signature, "confirmed");
  console.log("funded test wallet", signature);
}

const ata = await getOrCreateAssociatedTokenAccount(conn, test, mint, test.publicKey);
const need = BigInt(amount) * 10n ** 6n;
if (ata.amount < need) {
  const signature = await mintTo(conn, admin, mint, ata.address, admin, need - ata.amount);
  console.log("minted", (need - ata.amount).toString(), "in", signature);
}

const existing = await client.fetchMandate(test.publicKey, mint).catch(() => null);
if (existing !== null && existing.status !== "active") {
  const response = await fetch(`${host}/api/weir/close`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: test.publicKey.toBase58(), token: symbol }),
  });
  const prepared = await response.json();
  if (response.ok) {
    const transaction = Transaction.from(Buffer.from(prepared.transaction, "base64"));
    transaction.sign(test);
    const signature = await conn.sendRawTransaction(transaction.serialize(), {
      skipPreflight: false,
      preflightCommitment: "confirmed",
    });
    await conn.confirmTransaction(signature, "confirmed");
    console.log("closed old order", signature);
  }
}

const orderResponse = await fetch(`${host}/api/weir/order`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ wallet: test.publicKey.toBase58(), token: symbol, amount }),
});
const prepared = await orderResponse.json();
if (!orderResponse.ok) {
  throw new Error(prepared.error ?? "order request failed");
}
const transaction = Transaction.from(Buffer.from(prepared.transaction, "base64"));
transaction.sign(test);
const signature = await conn.sendRawTransaction(transaction.serialize(), {
  skipPreflight: false,
  preflightCommitment: "confirmed",
});
await conn.confirmTransaction(signature, "confirmed");
console.log("order created", signature, prepared.mandate, prepared.amount);

const mandate = await client.fetchMandate(test.publicKey, mint);
console.log("sell price", mandate.sellPriceUsd.toString(), "high", mandate.highTwapUsd.toString());

const dropResponse = await fetch(`${host}/api/weir/devnet`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ wallet: test.publicKey.toBase58(), token: symbol, action: "drop" }),
});
const drop = await dropResponse.json();
if (!dropResponse.ok) {
  throw new Error(drop.error ?? "drop request failed");
}
console.log("drop", drop);

for (let index = 0; index < 36; index += 1) {
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  const current = await client.fetchMandate(test.publicKey, mint);
  console.log("status", current.status, "below", current.belowCount, "exit", current.exitTwapUsd.toString());
  if (current.status !== "active") {
    console.log({
      status: current.status,
      exitTwapUsd: current.exitTwapUsd.toString(),
      usdcOut: current.usdcOut.toString(),
      feeUsdc: current.feeUsdc.toString(),
    });
    break;
  }
}