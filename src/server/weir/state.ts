import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";

import { usdcOut } from "../../guard-chain/math.ts";
import { WeirClient } from "../../weir-chain/client.ts";
import type { MandateAccount, PriceHistoryAccount, TokenConfigAccount } from "../../weir-chain/accounts.ts";
import { mandatePda } from "../../weir-chain/pdas.ts";
import { PROGRAM_ID } from "../../weir-chain/program.ts";
import type { GuardOrderView, GuardReceiptView, GuardStateView, GuardTokenView } from "../guard/state.ts";
import { getMarketFor } from "../guard/market.ts";
import {
  WEIR_PRICE_DECIMALS,
  WEIR_RULES,
  WEIR_USDC_DECIMALS,
  readWeirDevnet,
  weirConnection,
} from "./config.ts";
import { readWeirActivity, readWeirKeeperStatus, readWeirReceipt } from "./store.ts";
import { readManualPrice } from "./manual.ts";

const EXPONENT = -WEIR_PRICE_DECIMALS;
const TEST_DECIMALS = 6;

function valueUsd(value: bigint): number {
  return Number(value) / 10 ** WEIR_USDC_DECIMALS;
}

function maxTokensForCap(capUsdc: bigint, twapUsd: bigint): bigint {
  if (twapUsd <= 0n) {
    return 0n;
  }
  return (capUsdc * 10n ** BigInt(WEIR_PRICE_DECIMALS)) / twapUsd;
}

function orderView(
  mandate: MandateAccount,
  history: PriceHistoryAccount | null,
  owner: PublicKey,
  mint: PublicKey,
): GuardOrderView {
  const amountUsd =
    history !== null && history.twapUsd > 0n
      ? valueUsd(usdcOut(mandate.amount, history.twapUsd, EXPONENT, TEST_DECIMALS, WEIR_USDC_DECIMALS))
      : 0;
  return {
    status: mandate.status,
    amount: mandate.amount.toString(),
    amountUsd,
    expiry: mandate.expiry.toString(),
    mandate: mandatePda(owner, mint)[0].toBase58(),
    mandateId: mandate.mandateId.toString(),
    stopBps: mandate.stopBps,
    liquidityDropBps: mandate.liquidityDropBps,
    slippageBps: mandate.slippageBps,
    usdcOut: mandate.status === "exited" ? mandate.usdcOut.toString() : null,
    exitPrice: mandate.status === "exited" ? mandate.exitTwapUsd.toString() : null,
    exitTime: mandate.status === "exited" ? mandate.exitTime.toString() : null,
  };
}

function receiptView(
  mandate: MandateAccount | null,
  stored: ReturnType<typeof readWeirReceipt>,
): GuardReceiptView | null {
  if (mandate !== null && mandate.status === "exited") {
    return {
      amountIn: mandate.amount.toString(),
      amountOut: mandate.usdcOut.toString(),
      price: mandate.exitTwapUsd.toString(),
      triggerPrice: mandate.sellPriceUsd.toString(),
      exponent: EXPONENT,
      publishTime: mandate.exitTime.toString(),
      timestamp: mandate.exitTime.toString(),
      signature: stored?.signature ?? null,
      slot: stored?.slot ?? null,
    };
  }
  if (stored !== null) {
    return {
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
  return null;
}

export async function readWeirState(wallet?: string): Promise<GuardStateView> {
  const file = readWeirDevnet();
  const conn = weirConnection();
  const client = new WeirClient(conn);
  const keeper = readWeirKeeperStatus();
  const owner = wallet !== undefined && wallet.length > 0 ? new PublicKey(wallet) : null;

  const tokens = await Promise.all(
    file.tokens.map(async (token): Promise<GuardTokenView> => {
      const mint = new PublicKey(token.mint);
      const market = await getMarketFor(token).catch(() => null);
      const manual = readManualPrice(token.mint);
      let tokenConfig: TokenConfigAccount | null = null;
      let history: PriceHistoryAccount | null = null;
      try {
        tokenConfig = await client.fetchTokenConfig(mint);
        history = await client.fetchHistory(mint);
      } catch {
        tokenConfig = null;
        history = null;
      }

      let balance = 0n;
      let mandate: MandateAccount | null = null;
      if (owner !== null) {
        const ata = getAssociatedTokenAddressSync(mint, owner);
        const balanceInfo = await conn.getTokenAccountBalance(ata, "confirmed").catch(() => null);
        if (balanceInfo !== null) {
          balance = BigInt(balanceInfo.value.amount);
        }
        mandate = await client.fetchMandate(owner, mint).catch(() => null);
      }

      const stored = owner !== null ? readWeirReceipt(owner.toBase58(), token.mint) : null;
      const twapUsd = history?.twapUsd ?? 0n;
      const capUsdc = tokenConfig?.capUsdc ?? BigInt(token.capUsdc);
      const maxByCap = maxTokensForCap(capUsdc, twapUsd);
      const maxTokens = balance < maxByCap ? balance : maxByCap;

      return {
        symbol: token.symbol,
        name: token.name,
        demo: token.demo === true,
        realMint: token.realMint,
        mint: token.mint,
        tokenConfig: token.tokenConfig,
        priceAccount: token.history,
        priceUsd:
          manual !== null ? Number(manual) / 10 ** WEIR_PRICE_DECIMALS : market?.priceUsd ?? 0,
        change24h: manual !== null ? 0 : market?.change24h ?? 0,
        high24h: market?.high24h ?? 0,
        drawdownPercent: market?.drawdownPercent ?? 0,
        depthUsd: history !== null ? Number(history.depthUsd) / 10 ** WEIR_PRICE_DECIMALS : 0,
        onchainPrice: history !== null && history.twapValid ? history.twapUsd.toString() : null,
        onchainExponent: history !== null && history.twapValid ? EXPONENT : null,
        onchainTime:
          history !== null && history.twapAt > 0n
            ? new Date(Number(history.twapAt) * 1_000).toISOString()
            : null,
        balance: balance.toString(),
        balanceUsd:
          twapUsd > 0n
            ? valueUsd(usdcOut(balance, twapUsd, EXPONENT, TEST_DECIMALS, WEIR_USDC_DECIMALS))
            : 0,
        maxTokens: maxTokens.toString(),
        capUsdc: capUsdc.toString(),
        order: mandate !== null && owner !== null ? orderView(mandate, history, owner, mint) : null,
        receipt: receiptView(mandate, stored),
        watchHigh:
          mandate !== null && mandate.highTwapUsd > 0n
            ? Number(mandate.highTwapUsd) / 10 ** WEIR_PRICE_DECIMALS
            : null,
        watchDepthHigh:
          mandate !== null && mandate.highDepthUsd > 0n
            ? Number(mandate.highDepthUsd) / 10 ** WEIR_PRICE_DECIMALS
            : null,
        activity: readWeirActivity(token.mint),
      };
    }),
  );

  return {
    cluster: "devnet",
    program: PROGRAM_ID.toBase58(),
    wallet: wallet ?? null,
    tokens,
    rules: {
      stopPercent: WEIR_RULES.stopBps / 100,
      liquidityPercent: WEIR_RULES.liquidityDropBps / 100,
      slippagePercent: WEIR_RULES.slippageBps / 100,
      expiryDays: WEIR_RULES.expiryDays,
    },
    keeper,
    attribution: "Data by Coingecko API",
  };
}