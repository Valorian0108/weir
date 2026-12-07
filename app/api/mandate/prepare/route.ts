import { assertDevnet, connection } from "../../../../src/server/config";
import { jsonError, walletFrom } from "../../../../src/server/http";
import { prepareMandate } from "../../../../src/server/prepare";
import { registerMandate } from "../../../../src/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    assertDevnet();
    const body = (await request.json()) as Record<string, unknown>;
    const wallet = walletFrom(body);
    const prepared = await prepareMandate(connection(), {
      wallet,
      amount: String(body.amount ?? ""),
      stopBps: Number(body.stopBps),
      liquidityDropBps: Number(body.liquidityDropBps),
      slippageBps: Number(body.slippageBps),
      expiryDays: Number(body.expiryDays),
    });
    registerMandate(wallet);
    return Response.json(prepared);
  } catch (error) {
    return jsonError(error);
  }
}