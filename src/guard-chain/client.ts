import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import type { Signer } from "@solana/web3.js";
import {
  createApproveInstruction,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

import {
  decodeGlobalConfig,
  decodeMandate,
  decodePriceAccount,
  decodeTokenConfig,
  parseExitReceipt,
  type ExitReceipt,
  type GlobalConfigAccount,
  type MandateAccount,
  type PriceAccountData,
  type TokenConfigAccount,
} from "./accounts.ts";
import {
  closeMandateInstruction,
  createMandateInstruction,
  executeExitInstruction,
  initializeGlobalConfigInstruction,
  initializeTokenConfigInstruction,
  revokeInstruction,
  updatePriceInstruction,
  type CreateMandateArgs,
} from "./encoding.ts";
import {
  authorityPda,
  globalConfigPda,
  mandatePda,
  poolTokenPda,
  poolUsdcPda,
  pricePda,
  tokenConfigPda,
} from "./pdas.ts";
import { PROGRAM_ID } from "./program.ts";

export interface CreateMandateParams extends CreateMandateArgs {
  mint: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
}

export interface ExitParams {
  mint: PublicKey;
  owner: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
  poolToken: PublicKey;
  poolUsdc: PublicKey;
  mandateId: bigint;
  quotedUsdcOut: bigint;
  triggerPrice: bigint;
}

export interface UpdateAndExitParams extends ExitParams {
  price: bigint;
  exponent: number;
  publishTime: bigint;
}

export class GuardClient {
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
    return globalConfigPda()[0];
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

  async initializeGlobal(
    keeper: PublicKey,
    usdcMint: PublicKey,
  ): Promise<{ signature: string; config: PublicKey }> {
    const config = this.configAddress;
    const instruction = initializeGlobalConfigInstruction(
      { admin: this.payer.publicKey, config, usdcMint },
      keeper,
    );
    const signature = await this.send([instruction]);
    return { signature, config };
  }

  async initializeToken(
    mint: PublicKey,
    usdcMint: PublicKey,
    capUsdc: bigint,
    maxPriceAge: bigint,
  ): Promise<{
    signature: string;
    tokenConfig: PublicKey;
    price: PublicKey;
    poolToken: PublicKey;
    poolUsdc: PublicKey;
  }> {
    const config = this.configAddress;
    const tokenConfig = tokenConfigPda(mint)[0];
    const price = pricePda(mint)[0];
    const poolToken = poolTokenPda(mint)[0];
    const poolUsdc = poolUsdcPda(mint)[0];
    const instruction = initializeTokenConfigInstruction(
      {
        admin: this.payer.publicKey,
        config,
        mint,
        usdcMint,
        tokenConfig,
        price,
        poolToken,
        poolUsdc,
      },
      { capUsdc, maxPriceAge },
    );
    const signature = await this.send([instruction]);
    return { signature, tokenConfig, price, poolToken, poolUsdc };
  }

  async ensureAta(owner: PublicKey, mint: PublicKey): Promise<PublicKey> {
    const ata = getAssociatedTokenAddressSync(mint, owner);
    const info = await this.connection.getAccountInfo(ata, "confirmed");
    if (info !== null) {
      return ata;
    }
    const instruction = createAssociatedTokenAccountIdempotentInstruction(
      this.payer.publicKey,
      ata,
      owner,
      mint,
    );
    await this.send([instruction]);
    return ata;
  }

  async createMandate(params: CreateMandateParams): Promise<{
    signature: string;
    mandate: PublicKey;
    authority: PublicKey;
  }> {
    const config = this.configAddress;
    const tokenConfig = tokenConfigPda(params.mint)[0];
    const price = pricePda(params.mint)[0];
    const [mandate] = mandatePda(this.payer.publicKey, params.mint);
    const [authority] = authorityPda(mandate);

    const approve = createApproveInstruction(
      params.ownerToken,
      authority,
      this.payer.publicKey,
      params.amount,
    );
    const create = createMandateInstruction(
      {
        owner: this.payer.publicKey,
        config,
        mint: params.mint,
        tokenConfig,
        price,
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
    const signature = await this.send([approve, create]);
    return { signature, mandate, authority };
  }

  async updatePrice(
    mint: PublicKey,
    price: bigint,
    exponent: number,
    publishTime: bigint,
  ): Promise<string> {
    const config = this.configAddress;
    const tokenConfig = tokenConfigPda(mint)[0];
    const priceAccount = pricePda(mint)[0];
    const instruction = updatePriceInstruction(
      { keeper: this.payer.publicKey, config, tokenConfig, price: priceAccount },
      { price, exponent, publishTime },
    );
    return this.send([instruction]);
  }

  async executeExit(params: ExitParams): Promise<string> {
    const config = this.configAddress;
    const tokenConfig = tokenConfigPda(params.mint)[0];
    const priceAccount = pricePda(params.mint)[0];
    const [mandate] = mandatePda(params.owner, params.mint);
    const [authority] = authorityPda(mandate);
    const instruction = executeExitInstruction(
      {
        keeper: this.payer.publicKey,
        config,
        tokenConfig,
        price: priceAccount,
        mandate,
        owner: params.owner,
        authority,
        ownerToken: params.ownerToken,
        destination: params.destination,
        poolToken: params.poolToken,
        poolUsdc: params.poolUsdc,
      },
      {
        mandateId: params.mandateId,
        quotedUsdcOut: params.quotedUsdcOut,
        triggerPrice: params.triggerPrice,
      },
    );
    return this.send([instruction]);
  }

  async updateAndExit(params: UpdateAndExitParams): Promise<string> {
    const config = this.configAddress;
    const tokenConfig = tokenConfigPda(params.mint)[0];
    const priceAccount = pricePda(params.mint)[0];
    const [mandate] = mandatePda(params.owner, params.mint);
    const [authority] = authorityPda(mandate);

    const update = updatePriceInstruction(
      { keeper: this.payer.publicKey, config, tokenConfig, price: priceAccount },
      { price: params.price, exponent: params.exponent, publishTime: params.publishTime },
    );
    const exit = executeExitInstruction(
      {
        keeper: this.payer.publicKey,
        config,
        tokenConfig,
        price: priceAccount,
        mandate,
        owner: params.owner,
        authority,
        ownerToken: params.ownerToken,
        destination: params.destination,
        poolToken: params.poolToken,
        poolUsdc: params.poolUsdc,
      },
      {
        mandateId: params.mandateId,
        quotedUsdcOut: params.quotedUsdcOut,
        triggerPrice: params.triggerPrice,
      },
    );
    return this.send([update, exit]);
  }

  async revoke(mint: PublicKey, ownerToken: PublicKey): Promise<string> {
    const owner = this.payer.publicKey;
    const [mandate] = mandatePda(owner, mint);
    const instruction = revokeInstruction({ owner, mandate, ownerToken });
    return this.send([instruction]);
  }

  async close(mint: PublicKey): Promise<string> {
    const owner = this.payer.publicKey;
    const [mandate] = mandatePda(owner, mint);
    const instruction = closeMandateInstruction({ owner, mandate });
    return this.send([instruction]);
  }

  async fetchGlobal(): Promise<GlobalConfigAccount> {
    const info = await this.connection.getAccountInfo(this.configAddress, "confirmed");
    if (info === null) {
      throw new Error(`global config ${this.configAddress.toBase58()} does not exist`);
    }
    if (!info.owner.equals(PROGRAM_ID)) {
      throw new Error(
        `account ${this.configAddress.toBase58()} is owned by ${info.owner.toBase58()}, not the Guard program`,
      );
    }
    return decodeGlobalConfig(info.data);
  }

  async fetchTokenConfig(mint: PublicKey): Promise<TokenConfigAccount> {
    const address = tokenConfigPda(mint)[0];
    const info = await this.connection.getAccountInfo(address, "confirmed");
    if (info === null) {
      throw new Error(`token config ${address.toBase58()} does not exist for mint ${mint.toBase58()}`);
    }
    if (!info.owner.equals(PROGRAM_ID)) {
      throw new Error(`account ${address.toBase58()} is not owned by the Guard program`);
    }
    return decodeTokenConfig(info.data);
  }

  async fetchPrice(mint: PublicKey): Promise<PriceAccountData> {
    const address = pricePda(mint)[0];
    const info = await this.connection.getAccountInfo(address, "confirmed");
    if (info === null) {
      throw new Error(`price account ${address.toBase58()} does not exist for mint ${mint.toBase58()}`);
    }
    if (!info.owner.equals(PROGRAM_ID)) {
      throw new Error(`account ${address.toBase58()} is not owned by the Guard program`);
    }
    return decodePriceAccount(info.data);
  }

  async fetchMandate(owner: PublicKey, mint: PublicKey): Promise<MandateAccount> {
    const address = mandatePda(owner, mint)[0];
    const info = await this.connection.getAccountInfo(address, "confirmed");
    if (info === null) {
      throw new Error(`order ${address.toBase58()} does not exist for ${owner.toBase58()} on ${mint.toBase58()}`);
    }
    if (!info.owner.equals(PROGRAM_ID)) {
      throw new Error(`account ${address.toBase58()} is not owned by the Guard program`);
    }
    return decodeMandate(info.data);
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
}