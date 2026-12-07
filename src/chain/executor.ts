import { PublicKey } from "@solana/web3.js";

import type { ExecutionRequest, KeeperExecutor, MandateView } from "../keeper/types.ts";
import type { ConfigAccount, MandateAccount } from "./accounts.ts";
import { VaultClient } from "./client.ts";

export interface ExitAccounts {
  config: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
  poolToken: PublicKey;
  poolUsdc: PublicKey;
}

export class OnChainExecutor implements KeeperExecutor {
  private readonly client: VaultClient;
  private readonly accounts: ExitAccounts;

  constructor(client: VaultClient, accounts: ExitAccounts) {
    this.client = client;
    this.accounts = accounts;
  }

  async execute(request: ExecutionRequest): Promise<{ signature: string }> {
    const signature = await this.client.executeExit({
      config: this.accounts.config,
      mandate: new PublicKey(request.mandate.address),
      owner: new PublicKey(request.mandate.owner),
      ownerToken: this.accounts.ownerToken,
      destination: this.accounts.destination,
      poolToken: this.accounts.poolToken,
      poolUsdc: this.accounts.poolUsdc,
      minOut: request.minOut,
    });
    return { signature };
  }
}

export function toMandateView(
  address: string,
  mandate: MandateAccount,
  config: ConfigAccount,
): MandateView {
  return {
    address,
    owner: mandate.owner.toBase58(),
    amount: mandate.amount,
    slippageBps: mandate.slippageBps,
    expiry: Number(mandate.expiry),
    status: mandate.status,
    rateNumerator: config.mockRateNumerator,
    rateDenominator: config.mockRateDenominator,
  };
}