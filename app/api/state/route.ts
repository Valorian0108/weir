import { assertDevnet } from "../../../src/server/config";
import { jsonError } from "../../../src/server/http";
import { readState } from "../../../src/server/state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    assertDevnet();
    const wallet = new URL(request.url).searchParams.get("wallet") ?? undefined;
    const state = await readState(wallet);
    return Response.json(state, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return jsonError(error);
  }
}