import type { MarketSnapshot, TriggerDecision } from "../domain/types.ts";

export interface MandateView {
  address: string;
  owner: string;
  amount: bigint;
  slippageBps: number;
  expiry: number;
  status: "active" | "exited" | "revoked";
  rateNumerator: bigint;
  rateDenominator: bigint;
}

export interface KeeperDataSource {
  snapshot(): Promise<MarketSnapshot>;
}

export interface ExecutionRequest {
  mandate: MandateView;
  decision: TriggerDecision;
  minOut: bigint;
}

export interface KeeperExecutor {
  execute(request: ExecutionRequest): Promise<{ signature: string }>;
}

export type KeeperLevel = "info" | "warn" | "error";

export interface KeeperEvent {
  at: string;
  level: KeeperLevel;
  message: string;
  decision?: TriggerDecision;
}