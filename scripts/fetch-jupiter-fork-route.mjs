import { Keypair, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const env = readFileSync(".env", "utf8");
const helius = env.match(/^HELIUS_API_KEY=(.*)$/m)[1].trim();
const rpc = `https://mainnet.helius-rpc.com/?api-key=${helius}`;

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
  maxBytes: "900",
  dexes: "Raydium,Whirlpool,PancakeSwap",
  wrapAndUnwrapSol: "false",
  restrictIntermediateTokens: "true",
});
const res = await fetch(`https://api.jup.ag/swap/v2/build?${params}`);
if (!res.ok) {
  console.error("build", res.status, (await res.text()).slice(0, 300));
  process.exit(1);
}
const build = await res.json();

const swap = build.swapInstruction;
const keys = [...new Set(swap.accounts.map((a) => a.pubkey))];
const requestAccounts = async (pubkeys) => {
  const out = [];
  for (let i = 0; i < pubkeys.length; i += 100) {
    const chunk = pubkeys.slice(i, i + 100);
    const r = await fetch(rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getMultipleAccounts",
        params: [chunk, { encoding: "base64", commitment: "confirmed" }],
      }),
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    out.push(...j.result.value);
  }
  return out;
};

const infos = await requestAccounts(keys);
const accounts = {};
keys.forEach((key, i) => {
  const info = infos[i];
  accounts[key] = info && {
    owner: info.owner,
    lamports: info.lamports,
    executable: info.executable,
    rentEpoch: info.rentEpoch,
    data: info.data[0],
  };
});

const altKeys = Object.keys(build.addressesByLookupTableAddress ?? {});
const altInfos = await requestAccounts(altKeys);
const alts = {};
altKeys.forEach((key, i) => {
  alts[key] = altInfos[i] && { owner: altInfos[i].owner, data: altInfos[i].data[0] };
});

const ownerB58 = owner.publicKey.toBase58();
const authorityIndexes = swap.accounts
  .map((a, i) => (a.pubkey === ownerB58 ? i : -1))
  .filter((i) => i >= 0);
const ownerSourceAta = getAssociatedTokenAddressSync(new PublicKey(WIF), owner.publicKey).toBase58();
const sourceIndexes = swap.accounts
  .map((a, i) => (a.pubkey === ownerSourceAta ? i : -1))
  .filter((i) => i >= 0);

mkdirSync("programs/weir/tests/fixtures", { recursive: true });
writeFileSync(
  "programs/weir/tests/fixtures/jupiter-fork-route.json",
  JSON.stringify(
    {
      fetchedAt: new Date().toISOString(),
      endpoint: "https://api.jup.ag/swap/v2/build",
      keyless: true,
      params: Object.fromEntries(params),
      owner: ownerB58,
      ownerWifAta: ownerSourceAta,
      ownerUsdcAta: ownerUsdcAta.toBase58(),
      treasuryOwner: treasuryOwner.publicKey.toBase58(),
      treasury: treasuryAta.toBase58(),
      build,
      accounts,
      alts,
    },
    null,
    2,
  ),
);

console.log("route", build.routePlan.map((s) => `${s.swapInfo.label} ${s.swapInfo.inputMint.slice(0, 4)}>${s.swapInfo.outputMint.slice(0, 4)} ${s.swapInfo.inAmount}->${s.swapInfo.outAmount}`));
console.log("amounts", { out: build.outAmount, threshold: build.otherAmountThreshold, impact: build.priceImpactPct });
console.log("accounts", swap.accounts.length, "unique", keys.length, "alts", altKeys.length);
console.log("ownerIndexes", authorityIndexes, "sourceIndexes", sourceIndexes);
console.log("executable", keys.filter((k) => accounts[k]?.executable).map((k) => `${k} owner=${accounts[k].owner}`));
console.log("missing", keys.filter((k) => !accounts[k]));
console.log("setup", build.setupInstructions.map((ix) => ({ program: ix.programId, accounts: ix.accounts.map((a) => a.pubkey) })));
console.log("wrote jupiter-fork-route.json");