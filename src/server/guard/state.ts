import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";

import {
  decodeMandate,
  decodePriceAccount,
  type MandateAccount,
  type MandateStatus,
} from "../../guard-chain/accounts.ts";
import { usdcOut } from "../../guard-chain/math.ts";
import { mandatePda } from "../../guard-chain/pdas.ts";
import { PROGRAM_ID } from "../../guard-chain/program.ts";
import { guardConnection, readDevnet, RULES } from "./config.ts";
import { getMarketFor } from "./market.ts";
import {
  readActivity,
  readKeeperStatus,
  readStoredReceipt,
  type ActivityEntry,
  type KeeperTokenStatus,
} from "./store.ts";

const TEST_DECIMALS = 6;
const USD_DECIMALS = 6;
const EXPONENT = -8;

export interface GuardOrderView {
  status: MandateStatus;
  amount: string;
  amountUsd: number;
  expiry: string;
  mandate: string;
  mandateId: string;
  stopBps: number;
  liquidityDropBps: number;
  slippageBps: number;
  usdcOut: string | null;
  exitPrice: string | null;
  exitTime: string | null;
}

export interface GuardReceiptView {
  amountIn: string;
  amountOut: string;
  price: string;
  triggerPrice: string | null;
  exponent: number;
  publishTime: string | null;
  timestamp: string | null;
  signature: string | null;
  slot: number | null;
}

export interface GuardTokenView {
  symbol: string;
  name: string;
  demo: boolean;
  realMint: string;
  mint: string;
  tokenConfig: string;
  priceAccount: string;
  priceUsd: number;
  change24h: number;
  high24h: number;
  drawdownPercent: number;
  depthUsd: number;
  onchainPrice: string | null;
  onchainExponent: number | null;
  onchainTime: string | null;
  balance: string;
  balanceUsd: number;
  maxTokens: string;
  capUsdc: string;
  order: GuardOrderView | null;
  receipt: GuardReceiptView | null;
  watchHigh: number | null;
  watchDepthHigh: number | null;
  activity: ActivityEntry[];
}

export interface GuardStateView {
  cluster: "devnet";
  program: string;
  wallet: string | null;
  tokens: GuardTokenView[];
  rules: {
    stopPercent: number;
    liquidityPercent: number;
    slippagePercent: number;
    expiryDays: number;
  };
  keeper: {
    online: boolean;
    lastTick: string | null;
    tokens: Record<string, KeeperTokenStatus>;
  };
  attribution: string;
}

function valueUsd(value: bigint): number {
  return Number(value) / 10 ** USD_DECIMALS;
}

export function maxTokensForCap(capUsdc: bigint, price: bigint): bigint {
  if (price <= 0n) {
    return 0n;
  }
  const scale = TEST_DECIMALS - EXPONENT;
  return (capUsdc * 10n ** BigInt(scale)) / (price * 10n ** BigInt(USD_DECIMALS));
}

export async function readGuardState(wallet?: string): Promise<GuardStateView> {
  const file = readDevnet();
  const conn = guardConnection();
  const keeper = readKeeperStatus();
  const owner = wallet !== undefined && wallet.length > 0 ? new PublicKey(wallet) : null;

  const tokens = await Promise.all(
    file.tokens.map(async (token): Promise<GuardTokenView> => {
      const market = await getMarketFor(token).catch(() => null);
      const price = market !== null ? BigInt(Math.round(market.priceUsd * 1e8)) : 0n;

      const priceInfo = await conn
        .getAccountInfo(new PublicKey(token.priceAccount), "confirmed")
        .catch(() => null);
      const onchain = priceInfo !== null ? decodePriceAccount(priceInfo.data) : null;

      let balance = 0n;
      let mandate: MandateAccount | null = null;
      let receipt: GuardReceiptView | null = null;

      if (owner !== null) {
        const mint = new PublicKey(token.mint);
        const ata = getAssociatedTokenAddressSync(mint, owner);
        const balanceInfo = await conn
          .getTokenAccountBalance(ata, "confirmed")
          .catch(() => null);
        if (balanceInfo !== null) {
          balance = BigInt(balanceInfo.value.amount);
        }

        const [mandateKey] = mandatePda(owner, mint);
        const mandateInfo = await conn
          .getAccountInfo(mandateKey, "confirmed")
          .catch(() => null);
        if (mandateInfo !== null) {
          mandate = decodeMandate(mandateInfo.data);
        }

        const stored = readStoredReceipt(owner.toBase58(), token.mint);
        if (mandate !== null && mandate.status === "exited") {
          receipt = {
            amountIn: mandate.amount.toString(),
            amountOut: mandate.usdcOut.toString(),
            price: mandate.exitPrice.toString(),
            triggerPrice: stored?.triggerPrice ?? null,
            exponent: onchain?.exponent ?? EXPONENT,
            publishTime: stored?.publishTime ?? null,
            timestamp: mandate.exitTime.toString(),
            signature: stored?.signature ?? null,
            slot: stored?.slot ?? null,
          };
        } else if (stored !== null) {
          receipt = {
            amountIn: stored.amountIn,
            amountOut: stored.amountOut,
            price: stored.price,
            triggerPrice: stored.triggerPrice ?? null,
            exponent: stored.exponent,
            publishTime: stored.publishTime,
            timestamp: stored.timestamp,
            signature: stored.signature,
            slot: stored.slot,
          };
        }
      }

      const maxByCap =
        price > 0n ? maxTokensForCap(BigInt(token.capUsdc), price) : 0n;
      const maxTokens = balance < maxByCap ? balance : maxByCap;

      const order: GuardOrderView | null =
        mandate !== null && owner !== null
          ? {
              status: mandate.status,
              amount: mandate.amount.toString(),
              amountUsd:
                price > 0n
                  ? valueUsd(usdcOut(mandate.amount, price, EXPONENT, TEST_DECIMALS, USD_DECIMALS))
                  : 0,
              expiry: mandate.expiry.toString(),
              mandate: mandatePda(owner, new PublicKey(token.mint))[0].toBase58(),
              mandateId: mandate.mandateId.toString(),
              stopBps: mandate.stopBps,
              liquidityDropBps: mandate.liquidityDropBps,
              slippageBps: mandate.slippageBps,
              usdcOut: mandate.status === "exited" ? mandate.usdcOut.toString() : null,
              exitPrice: mandate.status === "exited" ? mandate.exitPrice.toString() : null,
              exitTime: mandate.status === "exited" ? mandate.exitTime.toString() : null,
            }
          : null;

      const keeperOrder =
        owner !== null ? keeper.orders[`${owner.toBase58()}:${token.mint}`] : undefined;

      return {
        symbol: token.symbol,
        name: token.name,
        demo: token.demo === true,
        realMint: token.realMint,
        mint: token.mint,
        tokenConfig: token.tokenConfig,
        priceAccount: token.priceAccount,
        priceUsd: market?.priceUsd ?? 0,
        change24h: market?.change24h ?? 0,
        high24h: market?.high24h ?? 0,
        drawdownPercent: market?.drawdownPercent ?? 0,
        depthUsd: market?.depthUsd ?? 0,
        onchainPrice: onchain !== null ? onchain.price.toString() : null,
        onchainExponent: onchain !== null ? onchain.exponent : null,
        onchainTime:
          onchain !== null && onchain.publishTime > 0n
            ? new Date(Number(onchain.publishTime) * 1_000).toISOString()
            : null,
        balance: balance.toString(),
        balanceUsd: price > 0n ? valueUsd(usdcOut(balance, price, EXPONENT, TEST_DECIMALS, USD_DECIMALS)) : 0,
        maxTokens: maxTokens.toString(),
        capUsdc: token.capUsdc,
        order,
        receipt,
        watchHigh: keeperOrder?.watch.high ?? null,
        watchDepthHigh: keeperOrder?.watch.depthHigh ?? null,
        activity: readActivity(token.mint),
      };
    }),
  );

  return {
    cluster: "devnet",
    program: PROGRAM_ID.toBase58(),
    wallet: wallet ?? null,
    tokens,
    rules: {
      stopPercent: RULES.stopBps / 100,
      liquidityPercent: RULES.liquidityDropBps / 100,
      slippagePercent: RULES.slippageBps / 100,
      expiryDays: RULES.expiryDays,
    },
    keeper: {
      online: keeper.online,
      lastTick: keeper.lastTick,
      tokens: keeper.tokens,
    },
    attribution: "Five prices by Coingecko API. DEMO is a simulation.",
  };
}