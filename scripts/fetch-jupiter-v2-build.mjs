import { Keypair, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { writeFileSync, mkdirSync } from "node:fs";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const owner = Keypair.fromSeed(new Uint8Array(32).fill(7));
const treasuryOwner = Keypair.fromSeed(new Uint8Array(32).fill(8));
const ownerUsdcAta = getAssociatedTokenAddressSync(new PublicKey(USDC), owner.publicKey);
const treasuryAta = getAssociatedTokenAddressSync(new PublicKey(USDC), treasuryOwner.publicKey);

const params = new URLSearchParams({
  inputMint: WIF,
  outputMint: USDC,
  amount: "2000000000",
  taker: owner.publicKey.toBase58(),
  slippageBps: "500",
  platformFeeBps: "50",
  feeAccount: treasuryAta.toBase58(),
  destinationTokenAccount: ownerUsdcAta.toBase58(),
  maxAccounts: "64",
  wrapAndUnwrapSol: "false",
});

const url = `https://api.jup.ag/swap/v2/build?${params}`;
const res = await fetch(url);

console.log("status", res.status);
if (!res.ok) {
  console.error((await res.text()).slice(0, 600));
  process.exit(1);
}

const build = await res.json();
console.log("route", build.routePlan?.map((step) => ({
  label: step.swapInfo.label,
  amm: step.swapInfo.ammKey,
  inMint: step.swapInfo.inputMint,
  outMint: step.swapInfo.outputMint,
  inAmount: step.swapInfo.inAmount,
  outAmount: step.swapInfo.outAmount,
})));
console.log("amounts", {
  in: build.inAmount,
  out: build.outAmount,
  threshold: build.otherAmountThreshold,
  slippageBps: build.slippageBps,
  platformFee: build.platformFee,
});
console.log("shape", {
  swapProgram: build.swapInstruction?.programId,
  swapAccounts: build.swapInstruction?.accounts?.length,
  swapDataBytes: build.swapInstruction ? Buffer.from(build.swapInstruction.data, "base64").length : 0,
  setup: build.setupInstructions?.length,
  cleanup: build.cleanupInstruction ? 1 : 0,
  other: build.otherInstructions?.length,
  altKeys: build.addressesByLookupTableAddress ? Object.keys(build.addressesByLookupTableAddress).length : 0,
  version: build.transactionVersion,
});
const signers = new Set();
for (const ix of [build.swapInstruction, ...(build.setupInstructions ?? [])]) {
  for (const a of ix.accounts ?? []) if (a.isSigner) signers.add(a.pubkey);
}
console.log("signers", [...signers]);

const swapAccounts = build.swapInstruction?.accounts ?? [];
console.log("swapAccounts", swapAccounts.map((a, i) => `${i}:${a.pubkey}:${a.isSigner ? "S" : ""}${a.isWritable ? "W" : ""}`));
console.log("treasuryIsFeeAccount", swapAccounts.some((a) => a.pubkey === treasuryAta.toBase58()));

mkdirSync("programs/weir/tests/fixtures", { recursive: true });
writeFileSync(
  "programs/weir/tests/fixtures/jupiter-route-v2.json",
  JSON.stringify(
    {
      fetchedAt: new Date().toISOString(),
      endpoint: "https://api.jup.ag/swap/v2/build",
      requestUrl: url,
      keyless: true,
      owner: owner.publicKey.toBase58(),
      ownerUsdcAta: ownerUsdcAta.toBase58(),
      treasury: treasuryAta.toBase58(),
      build,
    },
    null,
    2,
  ),
);
console.log("wrote jupiter-route-v2.json");