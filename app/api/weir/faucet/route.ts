import { NextRequest, NextResponse } from "next/server";

import { POST as guardFaucet } from "../../guard/faucet/route.ts";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  return guardFaucet(request);
}