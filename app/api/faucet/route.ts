import { loadWallet } from "../../../src/chain/wallet";
import { assertDevnet } from "../../../src/server/config";
import { fundWallet } from "../../../src/server/faucet";
import { jsonError, walletFrom } from "../../../src/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    assertDevnet();
    const body = (await request.json()) as Record<string, unknown>;
    const result = await fundWallet(walletFrom(body), loadWallet());
    return Response.json(result);
  } catch (error) {
    return jsonError(error);
  }
}