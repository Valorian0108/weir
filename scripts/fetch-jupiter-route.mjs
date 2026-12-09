import { Keypair, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { writeFileSync, mkdirSync } from "node:fs";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const owner = Keypair.fromSeed(new Uint8Array(32).fill(7));
const treasuryOwner = Keypair.fromSeed(new Uint8Array(32).fill(8));
const ownerWifAta = getAssociatedTokenAddressSync(new PublicKey(WIF), owner.publicKey);
const ownerUsdcAta = getAssociatedTokenAddressSync(new PublicKey(USDC), owner.publicKey);
const treasuryAta = getAssociatedTokenAddressSync(new PublicKey(USDC), treasuryOwner.publicKey);

const quoteUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${WIF}&outputMint=${USDC}&amount=2000000000&slippageBps=500&platformFeeBps=50&restrictIntermediateTokens=true`;
const quoteResponse = await fetch(quoteUrl);
if (!quoteResponse.ok) {
  console.error("quote", quoteResponse.status, (await quoteResponse.text()).slice(0, 300));
  process.exit(1);
}
const quote = await quoteResponse.json();
console.log("quote", {
  in: quote.inAmount,
  out: quote.outAmount,
  threshold: quote.otherAmountThreshold,
  impact: quote.priceImpactPct,
  platformFee: quote.platformFee,
  route: quote.routePlan.map((step) => ({
    label: step.swapInfo.label,
    amm: step.swapInfo.ammKey,
    inMint: step.swapInfo.inputMint,
    outMint: step.swapInfo.outputMint,
    inAmount: step.swapInfo.inAmount,
    outAmount: step.swapInfo.outAmount,
  })),
});

const swapResponse = await fetch("https://lite-api.jup.ag/swap/v1/swap-instructions", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    quoteResponse: quote,
    userPublicKey: owner.publicKey.toBase58(),
    wrapAndUnwrapSol: false,
    destinationTokenAccount: ownerUsdcAta.toBase58(),
    feeAccount: treasuryAta.toBase58(),
    dynamicComputeUnitLimit: true,
    prioritizationFeeLamports: 0,
  }),
});
if (!swapResponse.ok) {
  console.error("swap", swapResponse.status, (await swapResponse.text()).slice(0, 500));
  process.exit(1);
}
const instructions = await swapResponse.json();
console.log("owner", owner.publicKey.toBase58());
console.log("ownerWifAta", ownerWifAta.toBase58());
console.log("ownerUsdcAta", ownerUsdcAta.toBase58());
console.log("treasury", treasuryAta.toBase58());
console.log("shape", {
  program: instructions.swapInstruction?.programId,
  accounts: instructions.swapInstruction?.accounts?.length,
  dataLen: instructions.swapInstruction?.data?.length,
  setup: instructions.setupInstructions?.length,
  cleanup: instructions.cleanupInstructions?.length,
  compute: instructions.computeBudgetInstructions?.length,
  alt: instructions.addressLookupTableAddresses,
});
console.log(
  "swapAccounts",
  instructions.swapInstruction?.accounts?.slice(0, 20).map((a) => `${a.pubkey}:${a.isSigner ? "S" : ""}${a.isWritable ? "W" : ""}`),
);

mkdirSync("programs/weir/tests/fixtures", { recursive: true });
writeFileSync(
  "programs/weir/tests/fixtures/jupiter-route.json",
  JSON.stringify(
    {
      fetchedAt: new Date().toISOString(),
      owner: owner.publicKey.toBase58(),
      ownerWifAta: ownerWifAta.toBase58(),
      ownerUsdcAta: ownerUsdcAta.toBase58(),
      treasury: treasuryAta.toBase58(),
      quote,
      instructions,
    },
    null,
    2,
  ),
);
console.log("wrote jupiter-route.json");