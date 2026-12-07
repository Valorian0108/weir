import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram } from "@solana/web3.js";
import {
  createMint,
  getAccount,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";

import { VaultClient } from "../chain/client.ts";
import { OnChainExecutor, toMandateView } from "../chain/executor.ts";
import { authorityPda, configPda, mandatePda } from "../chain/pdas.ts";
import { PROGRAM_ID } from "../chain/program.ts";
import type { Envelope, MarketSnapshot, PoolSnapshot } from "../domain/types.ts";
import { Keeper } from "../keeper/loop.ts";

const DATA_DIR = join(process.cwd(), "data");
const STATE_PATH = join(DATA_DIR, "devnet.json");
const REFUSE_KEY_PATH = join(DATA_DIR, "refuse-owner.json");
const DEFAULT_RPC = "https://api.devnet.solana.com";
const TOKEN_DECIMALS = 6;
const ONE_TOKEN = 10n ** BigInt(TOKEN_DECIMALS);

const POOL_TOKEN = 1_000_000n * ONE_TOKEN;
const POOL_USDC = 100_000n * ONE_TOKEN;
const CAP = 10_000n * ONE_TOKEN;
const MANDATE_AMOUNT = 5_000n * ONE_TOKEN;
const REFUSE_AMOUNT = 100n * ONE_TOKEN;

interface DevnetState {
  cluster: "devnet";
  owner: string;
  tokenMint: string;
  usdcMint: string;
  ownerToken: string;
  destination: string;
  poolToken: string;
  poolUsdc: string;
  config: string;
  mandate?: string;
  authority?: string;
  expiry?: number;
  signatures: {
    config?: string;
    mandate?: string;
    exit?: string;
  };
  balances?: {
    tokenBefore: string;
    tokenAfter: string;
    usdcBefore: string;
    usdcAfter: string;
  };
  refuse?: {
    owner: string;
    ownerToken: string;
    destination: string;
    mandate: string;
    revokeSignature: string;
  };
}

function rpcUrl(): string {
  const url = process.env.VAULT_RPC_URL ?? DEFAULT_RPC;
  if (/mainnet/i.test(url) && process.env.VAULT_ALLOW_MAINNET !== "1") {
    throw new Error("this build is devnet only; refusing a mainnet RPC without VAULT_ALLOW_MAINNET=1");
  }
  return url;
}

function walletPath(): string {
  return (
    process.env.VAULT_KEYPAIR_FILE ??
    "\\\\wsl.localhost\\Ubuntu\\home\\user_realz\\krypt-solana\\keys\\owner.json"
  );
}

function loadWallet(): Keypair {
  const path = walletPath();
  if (!existsSync(path)) {
    throw new Error(`wallet keyfile not found at ${path}; set VAULT_KEYPAIR_FILE`);
  }
  const raw = JSON.parse(readFileSync(path, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function loadRefuseOwner(): Keypair {
  if (existsSync(REFUSE_KEY_PATH)) {
    const raw = JSON.parse(readFileSync(REFUSE_KEY_PATH, "utf8")) as number[];
    return Keypair.fromSecretKey(Uint8Array.from(raw));
  }
  const owner = Keypair.generate();
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(REFUSE_KEY_PATH, JSON.stringify(Array.from(owner.secretKey)), { mode: 0o600 });
  return owner;
}

function readState(): DevnetState | null {
  if (!existsSync(STATE_PATH)) {
    return null;
  }
  return JSON.parse(readFileSync(STATE_PATH, "utf8")) as DevnetState;
}

function requireState(): DevnetState {
  const state = readState();
  if (state === null) {
    throw new Error("no devnet state; run `npm run e2e -- setup` first");
  }
  if (state.cluster !== "devnet") {
    throw new Error(`state targets ${state.cluster}, not devnet`);
  }
  return state;
}

function saveState(state: DevnetState): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`);
}

function formatUnits(amount: bigint, decimals = TOKEN_DECIMALS): string {
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const base = 10n ** BigInt(decimals);
  const whole = absolute / base;
  const cents = ((absolute % base) * 100n) / base;
  return `${negative ? "-" : ""}${whole.toLocaleString("en-US")}.${cents.toString().padStart(2, "0")}`;
}

function formatSol(lamports: number): string {
  return `${(lamports / LAMPORTS_PER_SOL).toFixed(4)} SOL`;
}

function explorer(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

function line(label: string, value: string): void {
  console.log(`  ${label.padEnd(12)} ${value}`);
}

function header(connection: Connection, payer: Keypair, address: string): void {
  console.log("");
  console.log("Vault devnet run");
  line("cluster", address);
  line("program", PROGRAM_ID.toBase58());
  line("wallet", payer.publicKey.toBase58());
}

async function setup(connection: Connection, payer: Keypair): Promise<DevnetState> {
  const existing = readState();
  if (existing !== null) {
    if (existing.owner !== payer.publicKey.toBase58()) {
      throw new Error(
        `state belongs to ${existing.owner}, but the wallet is ${payer.publicKey.toBase58()}; remove data/devnet.json to start over`,
      );
    }
    console.log("");
    console.log("setup already done; reusing the devnet accounts");
    line("token mint", existing.tokenMint);
    line("usdc mint", existing.usdcMint);
    return existing;
  }

  console.log("");
  console.log("setup: two mints, four token accounts, one funded mock pool");
  const tokenMint = await createMint(connection, payer, payer.publicKey, null, TOKEN_DECIMALS);
  line("token mint", tokenMint.toBase58());

  const usdcMint = await createMint(connection, payer, payer.publicKey, null, TOKEN_DECIMALS);
  line("usdc mint", usdcMint.toBase58());

  const ownerToken = (
    await getOrCreateAssociatedTokenAccount(connection, payer, tokenMint, payer.publicKey)
  ).address;
  const destination = (
    await getOrCreateAssociatedTokenAccount(connection, payer, usdcMint, payer.publicKey)
  ).address;
  const config = configPda()[0];
  const poolToken = (
    await getOrCreateAssociatedTokenAccount(connection, payer, tokenMint, config, true)
  ).address;
  const poolUsdc = (
    await getOrCreateAssociatedTokenAccount(connection, payer, usdcMint, config, true)
  ).address;

  line("owner token", ownerToken.toBase58());
  line("owner usdc", destination.toBase58());
  line("pool token", poolToken.toBase58());
  line("pool usdc", poolUsdc.toBase58());

  await mintTo(connection, payer, tokenMint, ownerToken, payer, POOL_TOKEN);
  await mintTo(connection, payer, tokenMint, poolToken, payer, 10_000n * ONE_TOKEN);
  await mintTo(connection, payer, usdcMint, poolUsdc, payer, POOL_USDC);
  line("owner supply", `${formatUnits(POOL_TOKEN)} VLT`);
  line("pool liquidity", `${formatUnits(POOL_USDC)} USDC`);

  const state: DevnetState = {
    cluster: "devnet",
    owner: payer.publicKey.toBase58(),
    tokenMint: tokenMint.toBase58(),
    usdcMint: usdcMint.toBase58(),
    ownerToken: ownerToken.toBase58(),
    destination: destination.toBase58(),
    poolToken: poolToken.toBase58(),
    poolUsdc: poolUsdc.toBase58(),
    config: config.toBase58(),
    signatures: {},
  };
  saveState(state);
  return state;
}

async function initializeConfig(
  client: VaultClient,
  state: DevnetState,
): Promise<DevnetState> {
  const config = new PublicKey(state.config);
  if (state.signatures.config) {
    line("config", `already initialized in ${state.signatures.config}`);
    return state;
  }
  const existing = await client.connection.getAccountInfo(config, "confirmed");
  if (existing !== null) {
    line("config", "already initialized on chain");
    return state;
  }
  const { signature } = await client.initializeConfig({
    tokenMint: new PublicKey(state.tokenMint),
    usdcMint: new PublicKey(state.usdcMint),
    poolToken: new PublicKey(state.poolToken),
    poolUsdc: new PublicKey(state.poolUsdc),
    keeper: client.payer.publicKey,
    capAmount: CAP,
    mockRateNumerator: 1n,
    mockRateDenominator: 1n,
  });
  state.signatures.config = signature;
  saveState(state);
  line("config", signature);
  return state;
}

async function createMandate(
  client: VaultClient,
  state: DevnetState,
): Promise<DevnetState> {
  if (state.mandate) {
    line("mandate", `already created at ${state.mandate}`);
    return state;
  }
  const expiry = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
  const { signature, mandate, authority } = await client.createMandate({
    config: new PublicKey(state.config),
    ownerToken: new PublicKey(state.ownerToken),
    destination: new PublicKey(state.destination),
    amount: MANDATE_AMOUNT,
    stopBps: 2000,
    liquidityDropBps: 3000,
    slippageBps: 500,
    expiry: BigInt(expiry),
  });
  state.mandate = mandate.toBase58();
  state.authority = authority.toBase58();
  state.expiry = expiry;
  state.signatures.mandate = signature;
  saveState(state);
  line("delegate", `${formatUnits(MANDATE_AMOUNT)} VLT to ${authority.toBase58()}`);
  line("mandate", mandate.toBase58());
  line("tx", signature);
  return state;
}

function scriptedEnvelope(mandate: { stopBps: number; liquidityDropBps: number; slippageBps: number }): Envelope {
  return {
    token: "VLT",
    mint: "devnet",
    decimals: TOKEN_DECIMALS,
    qualifyingPools: ["devnet-pool"],
    minPoolDepthUsd: 100_000,
    maxPositionPctOfSmallestPool: 0.05,
    slippageCapPercent: mandate.slippageBps / 100,
    rule: {
      trailingStopPercent: mandate.stopBps / 100,
      liquidityDropPercent: mandate.liquidityDropBps / 100,
      liquidityWindowMinutes: 15,
      confirmationChecks: 2,
      confirmationIntervalSeconds: 0,
    },
  };
}

function scriptedSnapshots(): MarketSnapshot[] {
  const start = Date.now();
  const price = (value: number, index: number): MarketSnapshot => {
    const at = new Date(start + index * 1000).toISOString();
    const pool: PoolSnapshot = {
      address: "devnet-pool",
      name: "devnet mock pool",
      reserveUsd: 1_000_000,
      priceUsd: value,
      fetchedAt: at,
    };
    return {
      tokenMint: "devnet",
      priceUsd: value,
      executablePriceUsd: value,
      pools: [pool],
      fetchedAt: at,
    };
  };
  return [price(1, 0), price(0.7, 1), price(0.7, 2)];
}

async function exitMandate(
  connection: Connection,
  client: VaultClient,
  state: DevnetState,
): Promise<void> {
  if (!state.mandate || !state.expiry) {
    throw new Error("no mandate in state");
  }
  const mandateAddress = new PublicKey(state.mandate);
  const mandate = await client.fetchMandate(mandateAddress);
  const config = await client.fetchConfig(new PublicKey(state.config));

  if (mandate.status !== "active") {
    line("mandate", `already ${mandate.status}; no exit sent`);
    if (state.signatures.exit) {
      await printReceipt(client, state.signatures.exit);
    }
    return;
  }

  const beforeToken = await connection.getTokenAccountBalance(new PublicKey(state.ownerToken));
  const beforeUsdc = await connection.getTokenAccountBalance(new PublicKey(state.destination));
  const snapshots = scriptedSnapshots();
  let index = 0;
  const data = {
    snapshot: async (): Promise<MarketSnapshot> => {
      const snapshot = snapshots[index];
      if (snapshot === undefined) {
        throw new Error("the scripted market ran out of samples");
      }
      index += 1;
      return snapshot;
    },
  };

  console.log("");
  console.log("keeper rehearsal: 20 percent trailing stop, two confirmations");
  line("market", "scripted for the devnet run, not a live price");
  let exitSignature: string | null = null;
  const executor = new OnChainExecutor(client, {
    config: new PublicKey(state.config),
    ownerToken: new PublicKey(state.ownerToken),
    destination: new PublicKey(state.destination),
    poolToken: new PublicKey(state.poolToken),
    poolUsdc: new PublicKey(state.poolUsdc),
  });

  const keeper = new Keeper({
    envelope: scriptedEnvelope(mandate),
    mandate: toMandateView(state.mandate, mandate, config),
    data,
    executor: {
      execute: async (request) => {
        const result = await executor.execute(request);
        exitSignature = result.signature;
        return result;
      },
    },
    log: (event) => {
      console.log(`  ${event.level.padEnd(5)} ${event.message}`);
    },
    alert: async (message) => {
      console.log(`  alert ${message}`);
    },
    maxExecutionAttempts: 1,
  });

  for (let tick = 0; tick < 4; tick += 1) {
    await keeper.tick();
    if (exitSignature !== null) {
      break;
    }
  }
  if (exitSignature === null) {
    throw new Error("the keeper did not fire after four scripted checks");
  }

  const afterToken = await connection.getTokenAccountBalance(new PublicKey(state.ownerToken));
  const afterUsdc = await connection.getTokenAccountBalance(new PublicKey(state.destination));
  state.signatures.exit = exitSignature;
  state.balances = {
    tokenBefore: beforeToken.value.amount,
    tokenAfter: afterToken.value.amount,
    usdcBefore: beforeUsdc.value.amount,
    usdcAfter: afterUsdc.value.amount,
  };
  saveState(state);
  await printReceipt(client, exitSignature);
}

async function printReceipt(client: VaultClient, signature: string): Promise<void> {
  const { receipt, slot } = await client.getReceipt(signature);
  const state = requireState();
  console.log("");
  console.log("receipt");
  line("signature", signature);
  line("slot", String(slot));
  line("mandate", receipt.mandate.toBase58());
  line("amount in", `${formatUnits(receipt.amountIn)} VLT`);
  line("amount out", `${formatUnits(receipt.amountOut)} USDC`);
  line("min out", `${formatUnits(receipt.minOut)} USDC`);
  line("timestamp", new Date(Number(receipt.timestamp) * 1000).toISOString());
  line("status", (await client.fetchMandate(receipt.mandate)).status);
  if (state.balances) {
    line(
      "token",
      `${formatUnits(BigInt(state.balances.tokenBefore))} -> ${formatUnits(BigInt(state.balances.tokenAfter))} VLT`,
    );
    line(
      "usdc",
      `${formatUnits(BigInt(state.balances.usdcBefore))} -> ${formatUnits(BigInt(state.balances.usdcAfter))} USDC`,
    );
  }
  line("explorer", explorer(signature));
  console.log("");
  console.log("  the mock pool pays 1 USDC per VLT. Devnet only, no real funds.");
}

async function refuseExit(
  connection: Connection,
  payer: Keypair,
  client: VaultClient,
  state: DevnetState,
): Promise<void> {
  if (state.refuse) {
    console.log("");
    console.log("revoke proof already recorded");
    line("mandate", state.refuse.mandate);
    line("revoke", state.refuse.revokeSignature);
    await simulateRevoked(client, state, state.refuse);
    return;
  }

  console.log("");
  console.log("revoke proof: a second owner locks a second mandate, then revokes it");
  const owner = loadRefuseOwner();
  const balance = await connection.getBalance(owner.publicKey, "confirmed");
  if (balance < 0.02 * LAMPORTS_PER_SOL) {
    const signature = await client.send([
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: owner.publicKey,
        lamports: 0.05 * LAMPORTS_PER_SOL,
      }),
    ]);
    line("fund owner", signature);
  }

  const tokenMint = new PublicKey(state.tokenMint);
  const usdcMint = new PublicKey(state.usdcMint);
  const ownerClient = new VaultClient(connection, owner);
  const ownerToken = (
    await getOrCreateAssociatedTokenAccount(connection, payer, tokenMint, owner.publicKey)
  ).address;
  const destination = (
    await getOrCreateAssociatedTokenAccount(connection, payer, usdcMint, owner.publicKey)
  ).address;
  await mintTo(connection, payer, tokenMint, ownerToken, payer, REFUSE_AMOUNT);
  line("owner token", `${formatUnits(REFUSE_AMOUNT)} VLT at ${ownerToken.toBase58()}`);

  const [mandate] = mandatePda(owner.publicKey, tokenMint);
  const created = await ownerClient.createMandate({
    config: new PublicKey(state.config),
    ownerToken,
    destination,
    amount: REFUSE_AMOUNT,
    stopBps: 2000,
    liquidityDropBps: 3000,
    slippageBps: 500,
    expiry: BigInt(Math.floor(Date.now() / 1000) + 24 * 60 * 60),
  });
  line("mandate", `${mandate.toBase58()} in ${created.signature}`);

  const revokeSignature = await ownerClient.revoke({ mandate, ownerToken });
  const after = await ownerClient.fetchMandate(mandate);
  const tokenAccount = await getAccount(connection, ownerToken, "confirmed");
  line("revoke", revokeSignature);
  line("status", after.status);
  line("delegate", tokenAccount.delegate === null ? "none" : tokenAccount.delegate.toBase58());

  state.refuse = {
    owner: owner.publicKey.toBase58(),
    ownerToken: ownerToken.toBase58(),
    destination: destination.toBase58(),
    mandate: mandate.toBase58(),
    revokeSignature,
  };
  saveState(state);
  await simulateRevoked(client, state, state.refuse);
}

async function simulateRevoked(
  client: VaultClient,
  state: DevnetState,
  refuse: NonNullable<DevnetState["refuse"]>,
): Promise<void> {
  const result = await client.simulateExit({
    config: new PublicKey(state.config),
    mandate: new PublicKey(refuse.mandate),
    owner: new PublicKey(refuse.owner),
    ownerToken: new PublicKey(refuse.ownerToken),
    destination: new PublicKey(refuse.destination),
    poolToken: new PublicKey(state.poolToken),
    poolUsdc: new PublicKey(state.poolUsdc),
    minOut: REFUSE_AMOUNT * 95n / 100n,
  });
  const refused = result.err !== null && /6009|1779/.test(result.err);
  line("exit attempt", refused ? "refused: MandateNotActive (6009)" : `unexpected: ${result.err}`);
  if (!refused) {
    throw new Error(`the revoked mandate did not refuse the exit: ${result.err}`);
  }
}

async function status(connection: Connection, client: VaultClient, state: DevnetState): Promise<void> {
  console.log("");
  const config = await client.fetchConfig(new PublicKey(state.config));
  line("token mint", state.tokenMint);
  line("usdc mint", state.usdcMint);
  line("config", state.config);
  line("cap", `${formatUnits(config.capAmount)} VLT`);
  line("keeper", config.keeper.toBase58());
  if (state.mandate) {
    const mandate = await client.fetchMandate(new PublicKey(state.mandate));
    line("mandate", state.mandate);
    line("status", mandate.status);
    line("amount", `${formatUnits(mandate.amount)} VLT`);
    line("stop", `${mandate.stopBps / 100}% trailing`);
    line("liquidity", `${mandate.liquidityDropBps / 100}% drop`);
    line("slippage", `${mandate.slippageBps / 100}%`);
    line("expiry", new Date(Number(mandate.expiry) * 1000).toISOString());
    const tokenAccount = await getAccount(connection, new PublicKey(state.ownerToken), "confirmed");
    line("delegate", tokenAccount.delegate?.toBase58() ?? "none");
    line("delegated", `${formatUnits(tokenAccount.delegatedAmount)} VLT`);
  }
  for (const [label, address] of [
    ["owner token", state.ownerToken],
    ["owner usdc", state.destination],
    ["pool token", state.poolToken],
    ["pool usdc", state.poolUsdc],
  ] as const) {
    const balance = await connection.getTokenAccountBalance(new PublicKey(address));
    line(label, `${formatUnits(BigInt(balance.value.amount))} tokens`);
  }
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? "all";
  const connection = new Connection(rpcUrl(), "confirmed");
  const payer = loadWallet();
  const client = new VaultClient(connection, payer);
  const balance = await connection.getBalance(payer.publicKey, "confirmed");

  header(connection, payer, rpcUrl());
  line("balance", formatSol(balance));
  line("config pda", configPda()[0].toBase58());

  if (command === "setup") {
    if (balance < 0.1 * LAMPORTS_PER_SOL) {
      throw new Error(`the wallet needs at least 0.1 SOL for rent, it has ${formatSol(balance)}`);
    }
    await setup(connection, payer);
    return;
  }

  if (command === "run" || command === "all") {
    if (balance < 0.1 * LAMPORTS_PER_SOL) {
      throw new Error(`the wallet needs at least 0.1 SOL for rent, it has ${formatSol(balance)}`);
    }
    let state = await setup(connection, payer);
    state = await initializeConfig(client, state);
    state = await createMandate(client, state);
    await exitMandate(connection, client, state);
    if (command === "all") {
      await refuseExit(connection, payer, client, state);
    }
    return;
  }

  if (command === "status") {
    await status(connection, client, requireState());
    return;
  }

  if (command === "refuse") {
    await refuseExit(connection, payer, client, requireState());
    return;
  }

  console.log("");
  console.log("usage: node src/cli/devnet.ts [setup|run|status|refuse|all]");
  process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error("");
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
