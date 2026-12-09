import { ComputeBudgetProgram, PublicKey } from "@solana/web3.js";

import { usdcOut } from "../guard-chain/math.ts";
import { WeirClient } from "../weir-chain/client.ts";
import { observePriceInstruction } from "../weir-chain/encoding.ts";
import { loadWeirDevnetFile } from "../weir-chain/devnet.ts";
import { historyPda, mandatePda, tokenConfigPda } from "../weir-chain/pdas.ts";
import { appendWeirActivity, writeWeirReceipt } from "../server/weir/store.ts";
import { loadKeypair } from "./env.ts";
import { assertDevnet, connection } from "../server/config.ts";

const PRICE_DECIMALS = 9;
const DEPTH_USD = 1_500n * 1_000_000_000n;
const BATCH = 16;
const CONFIRM_WAIT_MS = 31_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  assertDevnet();
  const ownerArg = process.argv[2];
  const symbol = process.argv[3] ?? "DEMO";
  if (!ownerArg) {
    throw new Error("usage: node --env-file=.env src/cli/exit-weir-order.ts <owner> [symbol]");
  }
  const owner = new PublicKey(ownerArg);
  const file = loadWeirDevnetFile();
  const token = file.tokens.find((entry) => entry.symbol === symbol);
  if (token === undefined) {
    throw new Error(`unknown token ${symbol}`);
  }
  const mint = new PublicKey(token.mint);
  const keeper = loadKeypair();
  const client = new WeirClient(connection(), keeper);
  const config = client.configAddress;
  const tokenConfig = tokenConfigPda(mint)[0];
  const history = historyPda(mint)[0];
  const mandateKey = mandatePda(owner, mint)[0];
  const mandate = await client.fetchMandate(owner, mint);
  if (mandate.status !== "active") {
    throw new Error(`the order is ${mandate.status}`);
  }
  console.log(`order ${mandateKey.toBase58()} amount ${mandate.amount} sell ${mandate.sellPriceUsd}`);

  // Push the scripted price to the stop, in two batches, so the ring is full.
  for (let batch = 0; batch < 2; batch += 1) {
    const instruction = observePriceInstruction(
      { payer: keeper.publicKey, config, tokenConfig, history },
      mandate.sellPriceUsd,
      DEPTH_USD,
    );
    const instructions = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      ...Array.from({ length: BATCH }, () => instruction),
    ];
    const signature = await client.send(instructions);
    console.log(`seed ${batch + 1} ${signature}`);
  }

  await client.syncMandates(mint, [mandateKey]);
  console.log("first confirmation armed");
  await sleep(CONFIRM_WAIT_MS);
  await client.observePrice(mint, mandate.sellPriceUsd, DEPTH_USD);
  await client.syncMandates(mint, [mandateKey]);

  const current = await client.fetchMandate(owner, mint);
  if (current.belowCount < 2) {
    throw new Error(`the confirmation count is ${current.belowCount}`);
  }
  const tokenConfigData = await client.fetchTokenConfig(mint);
  const quote = usdcOut(
    current.amount,
    current.sellPriceUsd,
    -PRICE_DECIMALS,
    tokenConfigData.tokenDecimals,
    6,
  );
  const signature = await client.executeTestPoolExit({
    mint,
    owner,
    ownerToken: current.ownerToken,
    destination: current.destination,
    mandateId: current.mandateId,
    quotedUsdcOut: quote,
    trigger: 0,
  });
  const receipt = await client.getReceipt(signature);
  writeWeirReceipt({
    owner: owner.toBase58(),
    mint: token.mint,
    amountIn: receipt.receipt.amountIn.toString(),
    amountOut: receipt.receipt.netUsdc.toString(),
    price: receipt.receipt.twapUsd.toString(),
    triggerPrice: current.sellPriceUsd.toString(),
    exponent: -PRICE_DECIMALS,
    publishTime: receipt.receipt.timestamp.toString(),
    timestamp: receipt.receipt.timestamp.toString(),
    signature,
    slot: receipt.slot,
  });
  const sold = Number(receipt.receipt.amountIn) / 1_000_000;
  const usdc = Number(receipt.receipt.netUsdc) / 1_000_000;
  appendWeirActivity(
    token.mint,
    `Sold ${sold.toLocaleString("en-US")} ${symbol} for ${usdc.toFixed(2)} USDC at $0.64.`,
  );
  console.log(
    `exit ${signature} slot ${receipt.slot} net ${receipt.receipt.netUsdc} fee ${receipt.receipt.feeUsdc} twap ${receipt.receipt.twapUsd}`,
  );
}

main().catch((error: unknown) => {
  console.error(`exit failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});