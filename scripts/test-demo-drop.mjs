import { Transaction, PublicKey } from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";

import { loadKeypair } from "../src/cli/env.ts";
import { WeirClient } from "../src/weir-chain/client.ts";
import { loadWeirDevnetFile } from "../src/weir-chain/devnet.ts";
import { connection } from "../src/server/config.ts";
import { moveDevnetPrice } from "../src/server/weir/devnet.ts";
import { prepareWeirOrder } from "../src/server/weir/prepare.ts";

const symbol = process.argv[2] ?? "DEMO";
const amount = process.argv[3] ?? "400";
const file = loadWeirDevnetFile();
const token = file.tokens.find((entry) => entry.symbol === symbol);
if (token === undefined) {
  throw new Error(`unknown token ${symbol}`);
}
const conn = connection();
const keeper = loadKeypair();
const owner = keeper.publicKey;
const mint = new PublicKey(token.mint);
const client = new WeirClient(conn, keeper);

const ata = await getOrCreateAssociatedTokenAccount(conn, keeper, mint, owner);
const need = BigInt(amount) * 10n ** 6n;
if (ata.amount < need) {
  const signature = await mintTo(conn, keeper, mint, ata.address, keeper, need - ata.amount);
  console.log("minted", (need - ata.amount).toString(), "in", signature);
}

const prepared = await prepareWeirOrder({ wallet: owner.toBase58(), token: symbol, amount });
const transaction = Transaction.from(Buffer.from(prepared.transaction, "base64"));
transaction.sign(keeper);
const signature = await conn.sendRawTransaction(transaction.serialize(), {
  skipPreflight: false,
  preflightCommitment: "confirmed",
});
await conn.confirmTransaction(signature, "confirmed");
console.log("order created", signature, prepared.mandate, prepared.amount);

const mandate = await client.fetchMandate(owner, mint);
console.log("sell price", mandate.sellPriceUsd.toString(), "high", mandate.highTwapUsd.toString());

const drop = await moveDevnetPrice(owner.toBase58(), symbol, "drop");
console.log("drop", drop);

for (let index = 0; index < 36; index += 1) {
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  const current = await client.fetchMandate(owner, mint);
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