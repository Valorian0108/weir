import { Keypair } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const owner = Keypair.fromSeed(new Uint8Array(32).fill(7));
const treasuryOwner = Keypair.fromSeed(new Uint8Array(32).fill(8));
const ownerUsdcAta = getAssociatedTokenAddressSync(new PublicKey(USDC), owner.publicKey);
const treasuryAta = getAssociatedTokenAddressSync(new PublicKey(USDC), treasuryOwner.publicKey);

const variants = [
  { name: "base", extra: {} },
  { name: "restrict", extra: { restrictIntermediateTokens: "true" } },
  { name: "dexes", extra: { restrictIntermediateTokens: "true", dexes: "Raydium,Whirlpool,BisonFi" } },
];

for (const variant of variants) {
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
    ...variant.extra,
  });
  const res = await fetch(`https://api.jup.ag/swap/v2/build?${params}`);
  if (!res.ok) {
    console.log(variant.name, res.status, (await res.text()).slice(0, 200));
    continue;
  }
  const b = await res.json();
  const hops = b.routePlan.map((s) => `${s.swapInfo.label}:${s.swapInfo.inputMint.slice(0, 4)}>${s.swapInfo.outputMint.slice(0, 4)}`);
  console.log(variant.name, {
    out: b.outAmount,
    accounts: b.swapInstruction.accounts.length,
    setup: b.setupInstructions.length,
    alts: b.addressesByLookupTableAddress ? Object.keys(b.addressesByLookupTableAddress).length : 0,
    dataBytes: Buffer.from(b.swapInstruction.data, "base64").length,
    hops,
  });
}