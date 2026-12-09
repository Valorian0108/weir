import { NextRequest, NextResponse } from "next/server";

import { errorResponse } from "../../../../src/server/guard/http.ts";
import { executeWeirTestExit } from "../../../../src/server/weir/exit.ts";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = (await request.json()) as { wallet?: unknown; token?: unknown };
    if (typeof body.wallet !== "string" || typeof body.token !== "string") {
      throw new Error("wallet and token are required");
    }
    return NextResponse.json(await executeWeirTestExit(body.wallet, body.token));
  } catch (error) {
    return errorResponse(error);
  }
}