import { checkEnvelope } from "../domain/envelope.ts";
import { createTriggerState, evaluateTrigger } from "../domain/trigger.ts";
import type { Envelope, MarketSnapshot, TriggerDecision, TriggerState } from "../domain/types.ts";
import type {
  KeeperDataSource,
  KeeperEvent,
  KeeperExecutor,
  KeeperLevel,
  MandateView,
} from "./types.ts";

export interface KeeperOptions {
  envelope: Envelope;
  mandate: MandateView;
  data: KeeperDataSource;
  executor: KeeperExecutor;
  log: (event: KeeperEvent) => void;
  alert: (message: string) => Promise<void>;
  maxExecutionAttempts?: number;
  now?: () => Date;
}

export class Keeper {
  private readonly options: KeeperOptions;
  private readonly maxAttempts: number;
  private readonly now: () => Date;
  private state: TriggerState | null = null;
  private fired = false;
  private attempts = 0;

  constructor(options: KeeperOptions) {
    this.options = options;
    this.maxAttempts = options.maxExecutionAttempts ?? 3;
    this.now = options.now ?? (() => new Date());
  }

  async tick(): Promise<TriggerDecision | null> {
    if (this.fired) {
      return null;
    }
    if (this.options.mandate.status !== "active") {
      this.log("warn", `mandate ${this.options.mandate.address} is ${this.options.mandate.status}; no exit`);
      return null;
    }
    if (this.options.mandate.expiry <= Math.floor(this.now().getTime() / 1000)) {
      this.log("warn", "mandate expired; no exit");
      return null;
    }

    let snapshot: MarketSnapshot;
    try {
      snapshot = await this.options.data.snapshot();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.log("error", `data source failed: ${message}`);
      await this.options.alert(`Keeper data source failed: ${message}`);
      return null;
    }

    const envelope = checkEnvelope(this.options.envelope, snapshot.pools);
    if (!envelope.ok) {
      this.log("warn", `outside the envelope: ${envelope.reasons.join("; ")}`);
      return null;
    }

    if (this.state === null) {
      this.state = createTriggerState(snapshot, this.options.envelope);
      this.log("info", "watching");
      return null;
    }

    const result = evaluateTrigger(this.state, snapshot, this.options.envelope);
    this.state = result.state;

    if (!result.decision.fire) {
      this.log(
        "info",
        `watching: drawdown ${result.decision.drawdownPercent.toFixed(2)}%, depth drop ${result.decision.depthDropPercent.toFixed(2)}%`,
      );
      return result.decision;
    }

    const minOut = this.computeMinOut();
    this.log(
      "warn",
      `trigger: ${result.decision.reasons.join(", ")}; min out ${minOut}`,
      result.decision,
    );

    try {
      const receipt = await this.options.executor.execute({
        mandate: this.options.mandate,
        decision: result.decision,
        minOut,
      });
      this.fired = true;
      this.log("info", `exit submitted: ${receipt.signature}`, result.decision);
      await this.options.alert(`Vault exit submitted: ${receipt.signature}`);
    } catch (error) {
      this.attempts += 1;
      const message = error instanceof Error ? error.message : String(error);
      this.log("error", `exit attempt ${this.attempts} failed: ${message}`, result.decision);
      if (this.attempts >= this.maxAttempts) {
        this.fired = true;
        await this.options.alert(`Vault exit failed ${this.attempts} times: ${message}`);
      }
    }

    return result.decision;
  }

  private computeMinOut(): bigint {
    // Phase 2a mock rate. Phase 2b replaces this with the Jupiter quote.
    const mandate = this.options.mandate;
    const expected = (mandate.amount * mandate.rateNumerator) / mandate.rateDenominator;
    const bps = BigInt(10_000 - mandate.slippageBps);
    return (expected * bps) / 10_000n;
  }

  private log(level: KeeperLevel, message: string, decision?: TriggerDecision): void {
    this.options.log({
      at: this.now().toISOString(),
      level,
      message,
      decision,
    });
  }
}