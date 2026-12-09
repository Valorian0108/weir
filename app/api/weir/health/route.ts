import { NextResponse } from "next/server";

import { readWeirKeeperStatus } from "../../../../src/server/weir/store.ts";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const keeper = readWeirKeeperStatus();
  return NextResponse.json(
    {
      ok: keeper.online,
      keeper,
      at: new Date().toISOString(),
    },
    { status: keeper.online ? 200 : 503 },
  );
}