import { getAccount, getAssociatedTokenAddressSync, getMint } from "@solana/spl-token";
import { Connection, PublicKey } from "@solana/web3.js";

import { decodeMandate } from "../chain/accounts.ts";
import { authorityPda, configPda, mandatePda } from "../chain/pdas.ts";
import { PROGRAM_ID } from "../chain/program.ts";
import { connection, readConfig } from "./config.ts";
import { getSignal, type SignalView } from "./signal.ts";
import {
  readKeeper,
  registerMandate,
  type KeeperLogEntry,
  type ReceiptView,
} from "./store.ts";

export interface ConfigView {
  address: string;
  admin: string;
  keeper: string;
  tokenMint: string;
  usdcMint: string;
  poolToken: string;
  poolUsdc: string;
  capAmount: string;
  tokenDecimals: number;
  usdcDecimals: number;
  mockRateNumerator: string;
  mockRateDenominator: string;
}

export interface AccountView {
  address: string;
  tokenAccount: string;
  tokenBalance: string;
  usdcAccount: string;
  usdcBalance: string;
  hasTokenAccount: boolean;
  hasUsdcAccount: boolean;
  delegate: string | null;
  delegatedAmount: string;
  solLamports: number;
}

export interface MandateView {
  address: string;
  owner: string;
  ownerToken: string;
  destination: string;
  authority: string;
  amount: string;
  stopBps: number;
  liquidityDropBps: number;
  slippageBps: number;
  expiresAt: string;
  createdAt: string;
  status: "active" | "exited" | "revoked";
}

export interface KeeperView {
  online: boolean;
  lastTick: string | null;
  lastSignalAt: string | null;
  log: KeeperLogEntry[];
  receipt: ReceiptView | null;
}

export interface VaultState {
  cluster: string;
  program: string;
  config: ConfigView;
  signal: SignalView | null;
  signalError: string | null;
  account: AccountView | null;
  mandate: MandateView | null;
  keeper: KeeperView;
  readAt: string;
}

let decimalsCache:
  | { key: string; token: number; usdc: number }
  | null = null;

async function readDecimals(
  conn: ReturnType<typeof connection>,
  tokenMint: PublicKey,
  usdcMint: PublicKey,
): Promise<{ token: number; usdc: number }> {
  const key = `${tokenMint.toBase58()}:${usdcMint.toBase58()}`;
  if (decimalsCache !== null && decimalsCache.key === key) {
    return { token: decimalsCache.token, usdc: decimalsCache.usdc };
  }
  const [token, usdc] = await Promise.all([
    getMint(conn, tokenMint, "confirmed"),
    getMint(conn, usdcMint, "confirmed"),
  ]);
  decimalsCache = { key, token: token.decimals, usdc: usdc.decimals };
  return { token: token.decimals, usdc: usdc.decimals };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function readState(wallet?: string): Promise<VaultState> {
  const conn = connection();
  const configAddress = configPda()[0];
  const config = await readConfig(conn);
  const decimals = await readDecimals(conn, config.tokenMint, config.usdcMint);

  let signal: SignalView | null = null;
  let signalError: string | null = null;
  try {
    signal = await getSignal();
  } catch (error) {
    signalError = messageOf(error);
  }

  const keeper = readKeeper();
  const online =
    keeper.lastTick !== null && Date.now() - Date.parse(keeper.lastTick) < 90_000;

  let account: AccountView | null = null;
  let mandate: MandateView | null = null;

  if (wallet) {
    const owner = new PublicKey(wallet);
    const ownerToken = getAssociatedTokenAddressSync(config.tokenMint, owner);
    const usdcAccount = getAssociatedTokenAddressSync(config.usdcMint, owner);

    const token = await getAccount(conn, ownerToken, "confirmed").catch(() => null);
    const usdc = await getAccount(conn, usdcAccount, "confirmed").catch(() => null);
    const solLamports = await conn.getBalance(owner, "confirmed");

    account = {
      address: owner.toBase58(),
      tokenAccount: ownerToken.toBase58(),
      tokenBalance: token?.amount.toString() ?? "0",
      usdcAccount: usdcAccount.toBase58(),
      usdcBalance: usdc?.amount.toString() ?? "0",
      hasTokenAccount: token !== null,
      hasUsdcAccount: usdc !== null,
      delegate: token?.delegate?.toBase58() ?? null,
      delegatedAmount: token?.delegatedAmount.toString() ?? "0",
      solLamports,
    };

    const [mandateAddress] = mandatePda(owner, config.tokenMint);
    const info = await conn.getAccountInfo(mandateAddress, "confirmed");
    if (info !== null) {
      const decoded = decodeMandate(info.data);
      const [authority] = authorityPda(mandateAddress);
      mandate = {
        address: mandateAddress.toBase58(),
        owner: decoded.owner.toBase58(),
        ownerToken: decoded.ownerToken.toBase58(),
        destination: decoded.destination.toBase58(),
        authority: authority.toBase58(),
        amount: decoded.amount.toString(),
        stopBps: decoded.stopBps,
        liquidityDropBps: decoded.liquidityDropBps,
        slippageBps: decoded.slippageBps,
        expiresAt: new Date(Number(decoded.expiry) * 1000).toISOString(),
        createdAt: new Date(Number(decoded.createdAt) * 1000).toISOString(),
        status: decoded.status,
      };
      if (decoded.status === "active") {
        registerMandate(wallet);
      }
    }
  }

  return {
    cluster: "devnet",
    program: PROGRAM_ID.toBase58(),
    config: {
      address: configAddress.toBase58(),
      admin: config.admin.toBase58(),
      keeper: config.keeper.toBase58(),
      tokenMint: config.tokenMint.toBase58(),
      usdcMint: config.usdcMint.toBase58(),
      poolToken: config.poolToken.toBase58(),
      poolUsdc: config.poolUsdc.toBase58(),
      capAmount: config.capAmount.toString(),
      tokenDecimals: decimals.token,
      usdcDecimals: decimals.usdc,
      mockRateNumerator: config.mockRateNumerator.toString(),
      mockRateDenominator: config.mockRateDenominator.toString(),
    },
    signal,
    signalError,
    account,
    mandate,
    keeper: {
      online,
      lastTick: keeper.lastTick,
      lastSignalAt: keeper.lastSignalAt,
      log: keeper.log.slice(-8),
      receipt: wallet ? keeper.receipts[wallet] ?? null : null,
    },
    readAt: new Date().toISOString(),
  };
}