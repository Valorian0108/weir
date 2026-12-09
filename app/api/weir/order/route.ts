import { NextRequest, NextResponse } from "next/server";

import { errorResponse } from "../../../../src/server/guard/http.ts";
import { prepareWeirOrder } from "../../../../src/server/weir/prepare.ts";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = (await request.json()) as {
      wallet?: unknown;
      token?: unknown;
      amount?: unknown;
      demo?: unknown;
    };
    const demo = body.demo === true;
    if (typeof body.wallet !== "string" || typeof body.token !== "string") {
      throw new Error("wallet and token are required");
    }
    if (!demo && typeof body.amount !== "string") {
      throw new Error("amount is required");
    }
    return NextResponse.json(
      await prepareWeirOrder({
        wallet: body.wallet,
        token: body.token,
        amount: typeof body.amount === "string" ? body.amount : undefined,
        demo,
      }),
    );
  } catch (error) {
    return errorResponse(error);
  }
}