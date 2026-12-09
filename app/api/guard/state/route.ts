import { NextRequest, NextResponse } from "next/server";

import { errorResponse } from "../../../../src/server/guard/http.ts";
import { readGuardState } from "../../../../src/server/guard/state.ts";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const wallet = request.nextUrl.searchParams.get("wallet") ?? undefined;
    return NextResponse.json(await readGuardState(wallet));
  } catch (error) {
    return errorResponse(error);
  }
}