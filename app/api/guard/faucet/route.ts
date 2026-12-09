import { NextRequest, NextResponse } from "next/server";

import { fundGuardWallet } from "../../../../src/server/guard/faucet.ts";
import { errorResponse } from "../../../../src/server/guard/http.ts";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = (await request.json()) as { wallet?: unknown };
    if (typeof body.wallet !== "string" || body.wallet.length === 0) {
      throw new Error("wallet is required");
    }
    return NextResponse.json(await fundGuardWallet(body.wallet));
  } catch (error) {
    return errorResponse(error);
  }
}