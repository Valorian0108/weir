import { NextRequest, NextResponse } from "next/server";

import { errorResponse } from "../../../../src/server/guard/http.ts";
import { moveDevnetPrice, type DevnetPriceAction } from "../../../../src/server/weir/devnet.ts";

export const dynamic = "force-dynamic";

function asAction(value: unknown): DevnetPriceAction {
  if (value === "drop" || value === "reset") {
    return value;
  }
  throw new Error("action must be drop or reset");
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = (await request.json()) as {
      wallet?: unknown;
      token?: unknown;
      action?: unknown;
    };
    if (typeof body.wallet !== "string" || typeof body.token !== "string") {
      throw new Error("wallet and token are required");
    }
    return NextResponse.json(
      await moveDevnetPrice(body.wallet, body.token, asAction(body.action)),
    );
  } catch (error) {
    return errorResponse(error);
  }
}