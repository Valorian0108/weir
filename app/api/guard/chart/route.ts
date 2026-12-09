import { NextRequest, NextResponse } from "next/server";

import { errorResponse } from "../../../../src/server/guard/http.ts";
import { getChartFor } from "../../../../src/server/guard/market.ts";
import { readDevnet } from "../../../../src/server/guard/config.ts";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const symbol = (request.nextUrl.searchParams.get("token") ?? "WIF").toUpperCase();
    const range = request.nextUrl.searchParams.get("range") ?? "24h";
    if (range !== "1h" && range !== "24h") {
      throw new Error("range must be 1h or 24h");
    }
    const file = readDevnet();
    const token = file.tokens.find((entry) => entry.symbol === symbol);
    if (token === undefined) {
      throw new Error(`unknown token ${symbol}`);
    }
    return NextResponse.json(await getChartFor(token, range));
  } catch (error) {
    return errorResponse(error);
  }
}