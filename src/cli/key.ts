import { readFileSync } from "node:fs";

export function loadApiKey(): string {
  const direct = process.env.COINGECKO_API_KEY?.trim();
  if (direct) {
    return direct;
  }

  const file = process.env.COINGECKO_API_KEY_FILE?.trim();
  if (file) {
    const text = readFileSync(file, "utf8");
    const match = text.match(/^COINGECKO_API_KEY=(.*)$/m);
    const value = match?.[1]?.trim();
    if (value) {
      return value;
    }
    throw new Error(`COINGECKO_API_KEY not found in ${file}`);
  }

  throw new Error("Set COINGECKO_API_KEY or COINGECKO_API_KEY_FILE");
}