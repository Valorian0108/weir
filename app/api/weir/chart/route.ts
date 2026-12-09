import { NextRequest, NextResponse } from "next/server";

import { GET as guardChart } from "../../guard/chart/route.ts";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  return guardChart(request);
}