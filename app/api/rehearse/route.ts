import { assertDevnet } from "../../../src/server/config";
import { jsonError, walletFrom } from "../../../src/server/http";
import { rehearse } from "../../../src/server/rehearse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    assertDevnet();
    const body = (await request.json()) as Record<string, unknown>;
    const receipt = await rehearse(walletFrom(body));
    return Response.json({ receipt });
  } catch (error) {
    return jsonError(error);
  }
}