import { ComputeBudgetProgram, PublicKey } from "@solana/web3.js";

import { WeirClient } from "../weir-chain/client.ts";
import { observePriceInstruction } from "../weir-chain/encoding.ts";
import { loadWeirDevnetFile } from "../weir-chain/devnet.ts";
import { historyPda, tokenConfigPda } from "../weir-chain/pdas.ts";
import { loadKeypair } from "./env.ts";
import { assertDevnet, connection } from "../server/config.ts";

const PRICE_DECIMALS = 9;
const DEPTH_USD = 1_500n * 1_000_000_000n;
const SAMPLES = 10;

async function main(): Promise<void> {
  assertDevnet();
  const keeper = loadKeypair();
  const client = new WeirClient(connection(), keeper);
  const file = loadWeirDevnetFile();
  const config = client.configAddress;

  for (const token of file.tokens) {
    const mint = new PublicKey(token.mint);
    const history = historyPda(mint)[0];
    const reading = await client.fetchHistory(mint);
    if (reading.spotUsd === 0n) {
      console.log(`${token.symbol} has no reference price; skipped`);
      continue;
    }
    const instruction = observePriceInstruction(
      {
        payer: keeper.publicKey,
        config,
        tokenConfig: tokenConfigPda(mint)[0],
        history,
      },
      reading.spotUsd,
      DEPTH_USD,
    );
    const instructions = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      ...Array.from({ length: SAMPLES }, () => instruction),
    ];
    const signature = await client.send(instructions);
    const after = await client.fetchHistory(mint);
    console.log(
      `${token.symbol} seeded at ${reading.spotUsd} in ${signature}; valid=${after.twapValid} count=${after.count}`,
    );
  }
}

main().catch((error: unknown) => {
  console.error(`seed failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
