import { PublicKey } from "@solana/web3.js";
import { NextRequest, NextResponse } from "next/server";

import { decodeMandate } from "../../../../src/guard-chain/accounts.ts";
import { mandatePda } from "../../../../src/guard-chain/pdas.ts";
import { guardConnection, readDevnet } from "../../../../src/server/guard/config.ts";
import { errorResponse } from "../../../../src/server/guard/http.ts";
import { appendActivity } from "../../../../src/server/guard/store.ts";

export const dynamic = "force-dynamic";

type NoteEvent = "set" | "cancel" | "close";

const EVENTS: readonly NoteEvent[] = ["set", "cancel", "close"];

function asEvent(value: unknown): NoteEvent {
  if (typeof value !== "string" || !EVENTS.includes(value as NoteEvent)) {
    throw new Error("event must be set, cancel or close");
  }
  return value as NoteEvent;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = (await request.json()) as { wallet?: unknown; token?: unknown; event?: unknown };
    if (typeof body.wallet !== "string" || typeof body.token !== "string") {
      throw new Error("wallet and token are required");
    }
    const event = asEvent(body.event);
    const file = readDevnet();
    const token = file.tokens.find((entry) => entry.symbol === body.token);
    if (token === undefined) {
      throw new Error(`unknown token ${body.token}`);
    }
    const owner = new PublicKey(body.wallet);
    const mint = new PublicKey(token.mint);
    const [mandateKey] = mandatePda(owner, mint);
    const info = await guardConnection()
      .getAccountInfo(mandateKey, "confirmed")
      .catch(() => null);

    if (event === "set") {
      if (info === null) {
        throw new Error("the order account was not found");
      }
      const mandate = decodeMandate(info.data);
      if (mandate.status !== "active") {
        throw new Error(`the order is ${mandate.status}`);
      }
      const amount = (Number(mandate.amount) / 1_000_000).toLocaleString("en-US");
      if (token.demo === true) {
        appendActivity(
          token.mint,
          `Demo token order set for ${amount} ${token.symbol}. The price drops 20% after the first check.`,
        );
      } else {
        const label = mandate.stopBps === 2000 ? "Stop order" : "Demo order";
        const stop = mandate.stopBps / 100;
        appendActivity(
          token.mint,
          label === "Stop order"
            ? `${label} set for ${amount} ${token.symbol}.`
            : `${label} set for ${amount} ${token.symbol} with a ${stop}% stop.`,
        );
      }
    }

    if (event === "cancel") {
      if (info === null) {
        throw new Error("the order account was not found");
      }
      const mandate = decodeMandate(info.data);
      if (mandate.status !== "revoked") {
        throw new Error(`the order is ${mandate.status}`);
      }
      appendActivity(
        token.mint,
        `Cancelled. The permission to sell ${token.symbol} was removed. The ${token.symbol} stayed in the wallet.`,
      );
    }

    if (event === "close") {
      if (info !== null) {
        throw new Error("the order account is still open");
      }
      appendActivity(token.mint, "Order closed.");
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}