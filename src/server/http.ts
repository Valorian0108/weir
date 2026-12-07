export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function jsonError(error: unknown, status = 400): Response {
  return Response.json({ error: messageOf(error) }, { status });
}

export function walletFrom(body: unknown): string {
  if (
    typeof body !== "object" ||
    body === null ||
    typeof (body as { wallet?: unknown }).wallet !== "string"
  ) {
    throw new Error("wallet is required");
  }
  return (body as { wallet: string }).wallet;
}