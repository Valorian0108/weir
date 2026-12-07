import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import type { Signer } from "@solana/web3.js";
import { createApproveInstruction, createRevokeInstruction } from "@solana/spl-token";

import {
  decodeConfig,
  decodeMandate,
  parseExitReceipt,
  type ConfigAccount,
  type ExitReceipt,
  type MandateAccount,
} from "./accounts.ts";
import {
  createMandateInstruction,
  executeExitInstruction,
  initializeConfigInstruction,
  revokeInstruction,
  type CreateMandateArgs,
  type InitializeConfigArgs,
} from "./encoding.ts";
import { authorityPda, configPda, mandatePda } from "./pdas.ts";
import { PROGRAM_ID } from "./program.ts";

export interface CreateMandateParams extends CreateMandateArgs {
  config: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
}

export interface ExecuteExitParams {
  config: PublicKey;
  mandate: PublicKey;
  owner: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
  poolToken: PublicKey;
  poolUsdc: PublicKey;
  minOut: bigint;
}

export interface SimulationResult {
  err: string | null;
  logs: string[];
}

export class VaultClient {
  readonly connection: Connection;
  readonly payer: Keypair;

  constructor(connection: Connection, payer: Keypair) {
    this.connection = connection;
    this.payer = payer;
  }

  get programId(): PublicKey {
    return PROGRAM_ID;
  }

  get configAddress(): PublicKey {
    return configPda()[0];
  }

  async send(instructions: TransactionInstruction[], extraSigners: Signer[] = []): Promise<string> {
    const { blockhash, lastValidBlockHeight } =
      await this.connection.getLatestBlockhash("confirmed");
    const transaction = new Transaction({
      feePayer: this.payer.publicKey,
      recentBlockhash: blockhash,
    });
    transaction.lastValidBlockHeight = lastValidBlockHeight;
    transaction.add(...instructions);
    transaction.sign(this.payer, ...extraSigners);

    let signature: string;
    try {
      signature = await this.connection.sendRawTransaction(transaction.serialize(), {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`transaction was not accepted: ${message}`);
    }

    const confirmation = await this.connection.confirmTransaction(
      { signature, blockhash, lastValidBlockHeight },
      "confirmed",
    );
    if (confirmation.value.err) {
      throw new Error(`transaction ${signature} failed: ${JSON.stringify(confirmation.value.err)}`);
    }
    return signature;
  }

  async initializeConfig(args: InitializeConfigArgs): Promise<{
    signature: string;
    config: PublicKey;
  }> {
    const config = this.configAddress;
    const instruction = initializeConfigInstruction(
      { admin: this.payer.publicKey, config },
      args,
    );
    const signature = await this.send([instruction]);
    return { signature, config };
  }

  async fetchConfig(address: PublicKey = this.configAddress): Promise<ConfigAccount> {
    const info = await this.connection.getAccountInfo(address, "confirmed");
    if (info === null) {
      throw new Error(`config account ${address.toBase58()} does not exist on this cluster`);
    }
    if (!info.owner.equals(PROGRAM_ID)) {
      throw new Error(
        `account ${address.toBase58()} is owned by ${info.owner.toBase58()}, not the Vault program`,
      );
    }
    return decodeConfig(info.data);
  }

  async createMandate(params: CreateMandateParams): Promise<{
    signature: string;
    mandate: PublicKey;
    authority: PublicKey;
  }> {
    const config = await this.fetchConfig(params.config);
    const [mandate] = mandatePda(this.payer.publicKey, config.tokenMint);
    const [authority] = authorityPda(mandate);

    // Approve and create travel in one transaction. The mandate only exists if
    // the delegate is in place, and the delegate is not granted if the mandate
    // fails. One signature from the owner.
    const approveInstruction = createApproveInstruction(
      params.ownerToken,
      authority,
      this.payer.publicKey,
      params.amount,
    );
    const createInstruction = createMandateInstruction(
      {
        owner: this.payer.publicKey,
        config: params.config,
        mandate,
        authority,
        ownerToken: params.ownerToken,
        destination: params.destination,
      },
      {
        amount: params.amount,
        stopBps: params.stopBps,
        liquidityDropBps: params.liquidityDropBps,
        slippageBps: params.slippageBps,
        expiry: params.expiry,
      },
    );
    const signature = await this.send([approveInstruction, createInstruction]);
    return { signature, mandate, authority };
  }

  async revoke(params: { mandate: PublicKey; ownerToken: PublicKey }): Promise<string> {
    // Close the mandate and remove the SPL delegate in one transaction, so a
    // revoke leaves no standing approval behind.
    const closeInstruction = revokeInstruction({
      mandate: params.mandate,
      owner: this.payer.publicKey,
    });
    const delegateInstruction = createRevokeInstruction(
      params.ownerToken,
      this.payer.publicKey,
    );
    return this.send([closeInstruction, delegateInstruction]);
  }

  async fetchMandate(address: PublicKey): Promise<MandateAccount> {
    const info = await this.connection.getAccountInfo(address, "confirmed");
    if (info === null) {
      throw new Error(`mandate account ${address.toBase58()} does not exist on this cluster`);
    }
    if (!info.owner.equals(PROGRAM_ID)) {
      throw new Error(
        `account ${address.toBase58()} is owned by ${info.owner.toBase58()}, not the Vault program`,
      );
    }
    return decodeMandate(info.data);
  }

  async executeExit(params: ExecuteExitParams): Promise<string> {
    return this.send([this.exitInstruction(params)]);
  }

  async simulateExit(params: ExecuteExitParams): Promise<SimulationResult> {
    const { blockhash } = await this.connection.getLatestBlockhash("confirmed");
    const message = new TransactionMessage({
      payerKey: this.payer.publicKey,
      recentBlockhash: blockhash,
      instructions: [this.exitInstruction(params)],
    }).compileToV0Message();
    const transaction = new VersionedTransaction(message);
    const result = await this.connection.simulateTransaction(transaction, {
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: "confirmed",
    });
    return {
      err: result.value.err === null ? null : JSON.stringify(result.value.err),
      logs: result.value.logs ?? [],
    };
  }

  async getReceipt(signature: string): Promise<{
    receipt: ExitReceipt;
    slot: number;
    signature: string;
  }> {
    const transaction = await this.connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (transaction === null) {
      throw new Error(`transaction ${signature} was not found on this cluster`);
    }
    const receipt = parseExitReceipt(transaction.meta?.logMessages ?? null);
    if (receipt === null) {
      throw new Error(`transaction ${signature} does not carry an ExitExecuted event`);
    }
    return { receipt, slot: transaction.slot, signature };
  }

  private exitInstruction(params: ExecuteExitParams): TransactionInstruction {
    const [authority] = authorityPda(params.mandate);
    return executeExitInstruction(
      {
        config: params.config,
        mandate: params.mandate,
        owner: params.owner,
        keeper: this.payer.publicKey,
        authority,
        ownerToken: params.ownerToken,
        destination: params.destination,
        poolToken: params.poolToken,
        poolUsdc: params.poolUsdc,
      },
      { minOut: params.minOut },
    );
  }
}