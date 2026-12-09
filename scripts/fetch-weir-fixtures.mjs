import { Connection, PublicKey } from "@solana/web3.js";
import { writeFileSync, mkdirSync } from "node:fs";

const helius = process.env.HELIUS_API_KEY?.trim();
if (!helius) {
  console.error("HELIUS_API_KEY is missing");
  process.exit(1);
}
const connection = new Connection(`https://mainnet.helius-rpc.com/?api-key=${helius}`, "confirmed");

const base = {
  pyth_wif: "9Sn9FVu6WpufA8yZFSRuxYyFgpBrhc5PpTgB3mq2DcsG",
  pyth_sol: "7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE",
  pyth_bonk: "3nMpgBXnjBSDYupQQEVR7DZM65zkJCdKy1Up7nkqp99w",
  pyth_doge: "3sAaB6ndqk96bPN6wLC9ZsXCQaDzwUnCEBTA4aSJ1aVp",
  pyth_pepe: "Dy2e9ibAmWwCxCnbTXB3kTXyge3DTPud1dGdH98quiuH",
  wif_pool: "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKkirfPm5eyMx",
  bonk_pool: "5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9",
  sol_pool: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
  doge_pool: "7s9GwyhHTmszPpzYtLaUDFW3LYfuS6XCnFWrGqUk5X4n",
  pepe_pool: "HBfkHGsEefSkLQqQz3xpLzUsA1EmaikfZ4Fni8empMUt",
  mint_wif: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  mint_sol: "So11111111111111111111111111111111111111112",
  mint_bonk: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  mint_doge: "DoGEV7LASBkQbibMc5k5vKnTZoMg423GpJ5QtJEGfm7R",
  mint_pepe: "PEPEqnuuCDbBC89p1u9vpnP1KQ2oj1xTcQBsjt9X55m",
  mint_usdc: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
};

const addresses = Object.values(base);
const response = await connection.getMultipleAccountsInfo(addresses.map((a) => new PublicKey(a)));
const accounts = {};
const raw = {};
for (const [name, address] of Object.entries(base)) {
  const index = addresses.indexOf(address);
  const info = response[index];
  if (!info) throw new Error(`missing ${name}`);
  raw[name] = info;
  accounts[name] = {
    pubkey: address,
    owner: info.owner.toBase58(),
    lamports: info.lamports,
    data: info.data.toString("base64"),
  };
}

function key(data, offset) {
  return new PublicKey(data.subarray(offset, offset + 32)).toBase58();
}

const wifPool = raw.wif_pool.data;
console.log("WIF AMM mints", key(wifPool, 400), key(wifPool, 432));
console.log("WIF AMM vaults", key(wifPool, 336), key(wifPool, 368));
const wifVaults = [key(wifPool, 336), key(wifPool, 368)];

const bonkPool = raw.bonk_pool.data;
console.log("BONK Orca mints", key(bonkPool, 101), key(bonkPool, 181));
console.log("BONK Orca vaults", key(bonkPool, 133), key(bonkPool, 213));
const bonkVaults = [key(bonkPool, 133), key(bonkPool, 213)];

const solPool = raw.sol_pool.data;
console.log("SOL Orca mints", key(solPool, 101), key(solPool, 181));
console.log("SOL Orca vaults", key(solPool, 133), key(solPool, 213));
const solVaults = [key(solPool, 133), key(solPool, 213)];

const dogePool = raw.doge_pool.data;
console.log("DOGE CLMM mints", key(dogePool, 73), key(dogePool, 105));
console.log("DOGE CLMM vaults", key(dogePool, 137), key(dogePool, 169));
const dogeVaults = [key(dogePool, 137), key(dogePool, 169)];

const pepePool = raw.pepe_pool.data;
console.log("PEPE CLMM mints", key(pepePool, 73), key(pepePool, 105));
console.log("PEPE CLMM vaults", key(pepePool, 137), key(pepePool, 169));
const pepeVaults = [key(pepePool, 137), key(pepePool, 169)];

const extra = {
  wif_base_vault: wifVaults[0],
  wif_quote_vault: wifVaults[1],
  bonk_vault_a: bonkVaults[0],
  bonk_vault_b: bonkVaults[1],
  sol_vault_a: solVaults[0],
  sol_vault_b: solVaults[1],
  doge_vault_0: dogeVaults[0],
  doge_vault_1: dogeVaults[1],
  pepe_vault_0: pepeVaults[0],
  pepe_vault_1: pepeVaults[1],
};
const extraResponse = await connection.getMultipleAccountsInfo(
  Object.values(extra).map((a) => new PublicKey(a)),
);
for (const [name, address] of Object.entries(extra)) {
  const info = extraResponse[Object.values(extra).indexOf(address)];
  if (!info) throw new Error(`missing ${name}`);
  accounts[name] = {
    pubkey: address,
    owner: info.owner.toBase58(),
    lamports: info.lamports,
    data: info.data.toString("base64"),
  };
}

mkdirSync("programs/weir/tests/fixtures", { recursive: true });
writeFileSync(
  "programs/weir/tests/fixtures/mainnet-accounts.json",
  JSON.stringify({ fetchedAt: new Date().toISOString(), accounts }, null, 2),
);
console.log("wrote", Object.keys(accounts).length, "accounts");