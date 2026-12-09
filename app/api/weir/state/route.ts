import { NextRequest, NextResponse } from "next/server";

import { errorResponse } from "../../../../src/server/guard/http.ts";
import { readWeirState } from "../../../../src/server/weir/state.ts";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const wallet = request.nextUrl.searchParams.get("wallet") ?? undefined;
    return NextResponse.json(await readWeirState(wallet));
  } catch (error) {
    return errorResponse(error);
  }
}