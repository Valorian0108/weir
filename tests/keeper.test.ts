import test from "node:test";
import assert from "node:assert/strict";
import { Keeper } from "../src/keeper/loop.ts";
import type { KeeperOptions } from "../src/keeper/loop.ts";
import { WIF_ENVELOPE } from "../src/domain/envelope.ts";
import type { MarketSnapshot } from "../src/domain/types.ts";
import type {
  ExecutionRequest,
  KeeperDataSource,
  KeeperEvent,
  KeeperExecutor,
  MandateView,
} from "../src/keeper/types.ts";

const [POOL_A, POOL_B] = WIF_ENVELOPE.qualifyingPools;

function snapshot(
  at: string,
  price: number,
  depthA = 1_000_000,
  depthB = 1_000_000,
): MarketSnapshot {
  return {
    tokenMint: WIF_ENVELOPE.mint,
    priceUsd: price,
    executablePriceUsd: price,
    pools: [
      { address: POOL_A, name: "A", reserveUsd: depthA, priceUsd: price, fetchedAt: at },
      { address: POOL_B, name: "B", reserveUsd: depthB, priceUsd: price, fetchedAt: at },
    ],
    fetchedAt: at,
  };
}

function mandate(overrides: Partial<MandateView> = {}): MandateView {
  return {
    address: "mandate",
    owner: "owner",
    amount: 1000n,
    slippageBps: 500,
    expiry: 4_000_000_000,
    status: "active",
    rateNumerator: 1n,
    rateDenominator: 1n,
    ...overrides,
  };
}

class FakeData implements KeeperDataSource {
  private readonly snapshots: MarketSnapshot[];
  private index = 0;

  constructor(snapshots: MarketSnapshot[]) {
    this.snapshots = snapshots;
  }

  async snapshot(): Promise<MarketSnapshot> {
    const item = this.snapshots[Math.min(this.index, this.snapshots.length - 1)];
    this.index += 1;
    return item;
  }
}

class FailingData implements KeeperDataSource {
  async snapshot(): Promise<MarketSnapshot> {
    throw new Error("feed down");
  }
}

class FakeExecutor implements KeeperExecutor {
  calls: ExecutionRequest[] = [];

  async execute(request: ExecutionRequest): Promise<{ signature: string }> {
    this.calls.push(request);
    return { signature: "sig-1" };
  }
}

class FailingExecutor implements KeeperExecutor {
  attempts = 0;

  async execute(): Promise<{ signature: string }> {
    this.attempts += 1;
    throw new Error("route failed");
  }
}

function makeKeeper(
  data: KeeperDataSource,
  executor: KeeperExecutor,
  overrides: Partial<KeeperOptions> = {},
): { keeper: Keeper; events: KeeperEvent[]; alerts: string[] } {
  const events: KeeperEvent[] = [];
  const alerts: string[] = [];
  const keeper = new Keeper({
    envelope: WIF_ENVELOPE,
    mandate: mandate(),
    data,
    executor,
    log: (event) => events.push(event),
    alert: async (message) => {
      alerts.push(message);
    },
    now: () => new Date("2026-12-05T00:00:00.000Z"),
    ...overrides,
  });
  return { keeper, events, alerts };
}

test("fires once after two confirmations and computes the min out", async () => {
  const data = new FakeData([
    snapshot("2026-12-05T00:00:00.000Z", 1),
    snapshot("2026-12-05T00:00:30.000Z", 0.8),
    snapshot("2026-12-05T00:01:00.000Z", 0.8),
    snapshot("2026-12-05T00:01:30.000Z", 0.8),
  ]);
  const executor = new FakeExecutor();
  const { keeper } = makeKeeper(data, executor);

  await keeper.tick();
  await keeper.tick();
  assert.equal(executor.calls.length, 0, "one confirmation must not fire");

  await keeper.tick();
  assert.equal(executor.calls.length, 1, "two confirmations must fire");
  assert.equal(executor.calls[0].minOut, 950n);

  await keeper.tick();
  assert.equal(executor.calls.length, 1, "a fired keeper must not fire again");
});

test("a recovery resets the confirmation count", async () => {
  const data = new FakeData([
    snapshot("2026-12-05T00:00:00.000Z", 1),
    snapshot("2026-12-05T00:00:30.000Z", 0.8),
    snapshot("2026-12-05T00:01:00.000Z", 1),
  ]);
  const executor = new FakeExecutor();
  const { keeper } = makeKeeper(data, executor);

  await keeper.tick();
  await keeper.tick();
  await keeper.tick();
  assert.equal(executor.calls.length, 0);
});

test("retries a failed execution three times and then stops", async () => {
  const data = new FakeData([
    snapshot("2026-12-05T00:00:00.000Z", 1),
    snapshot("2026-12-05T00:00:30.000Z", 0.8),
    snapshot("2026-12-05T00:01:00.000Z", 0.8),
    snapshot("2026-12-05T00:01:30.000Z", 0.8),
    snapshot("2026-12-05T00:02:00.000Z", 0.8),
    snapshot("2026-12-05T00:02:30.000Z", 0.8),
  ]);
  const executor = new FailingExecutor();
  const { keeper, alerts } = makeKeeper(data, executor, { maxExecutionAttempts: 3 });

  await keeper.tick();
  await keeper.tick();
  await keeper.tick();
  await keeper.tick();
  await keeper.tick();
  assert.equal(executor.attempts, 3);
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /failed 3 times/);

  await keeper.tick();
  assert.equal(executor.attempts, 3, "a stopped keeper must not retry");
});

test("refuses a token outside the envelope", async () => {
  const data = new FakeData([snapshot("2026-12-05T00:00:00.000Z", 1, 10_000, 10_000)]);
  const executor = new FakeExecutor();
  const { keeper, events } = makeKeeper(data, executor);

  await keeper.tick();
  assert.equal(executor.calls.length, 0);
  assert.ok(events.some((event) => event.message.includes("outside the envelope")));
});

test("refuses an expired mandate", async () => {
  const data = new FakeData([snapshot("2026-12-05T00:00:00.000Z", 1)]);
  const executor = new FakeExecutor();
  const { keeper, events } = makeKeeper(data, executor, {
    mandate: mandate({ expiry: 1 }),
  });

  await keeper.tick();
  assert.equal(executor.calls.length, 0);
  assert.ok(events.some((event) => event.message.includes("expired")));
});

test("alerts on a data source failure", async () => {
  const executor = new FakeExecutor();
  const { keeper, alerts } = makeKeeper(new FailingData(), executor);

  await keeper.tick();
  assert.equal(executor.calls.length, 0);
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /feed down/);
});