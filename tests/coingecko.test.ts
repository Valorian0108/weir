import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  CoinGeckoClient,
  parseOhlcv,
  parseTokenPools,
} from "../src/data/coingecko.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(join(here, "..", "fixtures", "wif-token.json"), "utf8").replace(/^\uFEFF/, ""),
);

test("parseTokenPools reads the WIF fixture", () => {
  const parsed = parseTokenPools(fixture);
  assert.equal(parsed.token.symbol, "$WIF");
  assert.equal(parsed.token.address, "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm");
  assert.ok(parsed.token.priceUsd > 0);
  assert.equal(parsed.pools.length, 3);
  const main = parsed.pools.find(
    (pool) => pool.address === "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKkirfPm5eyMx",
  );
  assert.ok(main, "main pool must be present");
  assert.ok(main.reserveUsd > 3_000_000);
});

test("parseTokenPools refuses a malformed payload", () => {
  assert.throws(() => parseTokenPools({}), /data.attributes/);
});

test("parseOhlcv reads rows and converts timestamps", () => {
  const parsed = parseOhlcv({
    data: {
      attributes: {
        ohlcv_list: [[1_796_000_000, 0.1, 0.11, 0.09, 0.105, 1234.5]],
      },
    },
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].close, 0.105);
  assert.equal(parsed[0].at, new Date(1_796_000_000 * 1000).toISOString());
});

test("parseOhlcv refuses a malformed row", () => {
  assert.throws(
    () => parseOhlcv({ data: { attributes: { ohlcv_list: [[1, 2, 3]] } } }),
    /malformed/,
  );
});

test("the client sends the Pro key and parses the fixture", async () => {
  let seenKey = "";
  const fakeFetch = async (_url: string | URL | Request, init?: RequestInit) => {
    seenKey = String((init?.headers as Record<string, string>)["x-cg-pro-api-key"]);
    return new Response(JSON.stringify(fixture), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const client = new CoinGeckoClient({ apiKey: "test-key", fetchImpl: fakeFetch as typeof fetch });
  const result = await client.getTokenPools("EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm");
  assert.equal(seenKey, "test-key");
  assert.equal(result.pools.length, 3);
});

test("the client refuses a rejected key without echoing it", async () => {
  const fakeFetch = async () =>
    new Response("unauthorized", { status: 401, headers: { "content-type": "text/plain" } });
  const client = new CoinGeckoClient({ apiKey: "secret-key", fetchImpl: fakeFetch as typeof fetch });
  await assert.rejects(
    () => client.getTokenPools("EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm"),
    (error: Error) => {
      assert.match(error.message, /HTTP 401/);
      assert.doesNotMatch(error.message, /secret-key/);
      return true;
    },
  );
});

test("the client refuses an invalid mint before the network", async () => {
  let called = false;
  const fakeFetch = async () => {
    called = true;
    return new Response("{}", { status: 200 });
  };
  const client = new CoinGeckoClient({ apiKey: "test-key", fetchImpl: fakeFetch as typeof fetch });
  await assert.rejects(() => client.getTokenPools("not a mint"), /base58/);
  assert.equal(called, false);
});