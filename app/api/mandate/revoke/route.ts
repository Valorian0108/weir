import { assertDevnet, connection } from "../../../../src/server/config";
import { jsonError, walletFrom } from "../../../../src/server/http";
import { prepareRevoke } from "../../../../src/server/prepare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    assertDevnet();
    const body = (await request.json()) as Record<string, unknown>;
    const prepared = await prepareRevoke(connection(), walletFrom(body));
    return Response.json(prepared);
  } catch (error) {
    return jsonError(error);
  }
}