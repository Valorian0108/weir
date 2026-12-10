import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
  VersionedTransaction,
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
  decodePriceHistory,
  decodeTokenConfig,
  parseExitReceipt,
  type ExitReceipt,
  type GlobalConfigAccount,
  type MandateAccount,
  type PriceHistoryAccount,
  type TokenConfigAccount,
} from "./accounts.ts";
import {
  closeMandateInstruction,
  createMandateInstruction,
  executeExitInstruction,
  expireInstruction,
  initializeGlobalConfigInstruction,
  initializeTokenConfigInstruction,
  observePriceInstruction,
  revokeInstruction,
  syncMandatesInstruction,
  type CreateMandateArgs,
  type ExecuteExitAccounts,
  type TokenParamsInput,
} from "./encoding.ts";
import {
  authorityPda,
  globalConfigPda,
  historyPda,
  mandatePda,
  poolTokenPda,
  poolUsdcPda,
  tokenConfigPda,
} from "./pdas.ts";
import { JUPITER_PROGRAM_ID, PROGRAM_ID } from "./program.ts";
import {
  buildJupiterExitTransaction,
  fetchJupiterBuild,
  prepareJupiterRoute,
  type JupiterBuildResponse,
  type PreparedJupiterRoute,
} from "./route.ts";

export interface CreateMandateParams extends CreateMandateArgs {
  owner: PublicKey;
  mint: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
}

export interface JupiterExitParams {
  mint: PublicKey;
  owner: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
  mandateId: bigint;
  trigger: number;
}

export interface JupiterExitResult {
  signature: string;
  route: PreparedJupiterRoute;
  quote: JupiterBuildResponse;
}

export interface TestPoolExitParams {
  mint: PublicKey;
  owner: PublicKey;
  ownerToken: PublicKey;
  destination: PublicKey;
  mandateId: bigint;
  quotedUsdcOut: bigint;
  trigger: number;
}

export class WeirClient {
  readonly connection: Connection;
  readonly payer: Keypair | null;
  readonly programId: PublicKey;
  readonly jupiterApiKey: string | undefined;
  readonly jupiterBaseUrl: string | undefined;
  readonly jupiterDexes: string | undefined;

  constructor(
    connection: Connection,
    payer: Keypair | null = null,
    options: { programId?: PublicKey; jupiterApiKey?: string; jupiterBaseUrl?: string; jupiterDexes?: string } = {},
  ) {
    this.connection = connection;
    this.payer = payer;
    this.programId = options.programId ?? PROGRAM_ID;
    this.jupiterApiKey = options.jupiterApiKey;
    this.jupiterBaseUrl = options.jupiterBaseUrl;
    this.jupiterDexes = options.jupiterDexes;
  }

  get configAddress(): PublicKey {
    return globalConfigPda(this.programId)[0];
  }

  requirePayer(): Keypair {
    if (this.payer === null) {
      throw new Error("this action needs a signing keypair");
    }
    return this.payer;
  }

  async send(instructions: TransactionInstruction[], extraSigners: Signer[] = []): Promise<string> {
    const payer = this.requirePayer();
    const { blockhash, lastValidBlockHeight } =
      await this.connection.getLatestBlockhash("confirmed");
    const transaction = new Transaction({ feePayer: payer.publicKey, recentBlockhash: blockhash });
    transaction.lastValidBlockHeight = lastValidBlockHeight;
    transaction.add(...instructions);
    transaction.sign(payer, ...extraSigners);
    const signature = await this.connection.sendRawTransaction(transaction.serialize(), {
      skipPreflight: false,
      preflightCommitment: "confirmed",
    });
    await this.confirm(signature, lastValidBlockHeight);
    return signature;
  }

  async sendVersioned(
    transaction: VersionedTransaction,
    _blockhash: string,
    lastValidBlockHeight: number,
  ): Promise<string> {
    const signature = await this.connection.sendRawTransaction(transaction.serialize(), {
      skipPreflight: false,
      preflightCommitment: "confirmed",
      maxRetries: 3,
    });
    await this.confirm(signature, lastValidBlockHeight);
    return signature;
  }

  private async confirm(signature: string, lastValidBlockHeight: number): Promise<void> {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const status = await this.connection.getSignatureStatus(signature, {
        searchTransactionHistory: true,
      });
      const value = status.value;
      if (value !== null && value !== undefined) {
        if (value.err) {
          throw new Error(`transaction ${signature} failed: ${JSON.stringify(value.err)}`);
        }
        if (
          value.confirmationStatus === "confirmed" ||
          value.confirmationStatus === "finalized"
        ) {
          return;
        }
      }
      const height = await this.connection.getBlockHeight("confirmed");
      if (height > lastValidBlockHeight) {
        throw new Error(`transaction ${signature} expired before confirmation`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    throw new Error(`transaction ${signature} was not confirmed in time`);
  }

  async initializeGlobal(
    admin: Keypair,
    usdcMint: PublicKey,
    treasury: PublicKey,
    feeBps: number,
  ): Promise<{ signature: string; config: PublicKey }> {
    const config = this.configAddress;
    const instruction = initializeGlobalConfigInstruction(
      { admin: admin.publicKey, config, usdcMint, treasury },
      feeBps,
    );
    const signature = await new WeirClient(this.connection, admin, {
      programId: this.programId,
    }).send([instruction]);
    return { signature, config };
  }

  async initializeToken(
    admin: Keypair,
    mint: PublicKey,
    usdcMint: PublicKey,
    params: TokenParamsInput,
  ): Promise<{
    signature: string;
    tokenConfig: PublicKey;
    history: PublicKey;
    testPoolToken: PublicKey;
    testPoolUsdc: PublicKey;
  }> {
    const config = this.configAddress;
    const tokenConfig = tokenConfigPda(mint, this.programId)[0];
    const history = historyPda(mint, this.programId)[0];
    const testPoolToken = poolTokenPda(mint, this.programId)[0];
    const testPoolUsdc = poolUsdcPda(mint, this.programId)[0];
    const instruction = initializeTokenConfigInstruction(
      {
        admin: admin.publicKey,
        config,
        mint,
        usdcMint,
        tokenConfig,
        history,
        testPoolToken,
        testPoolUsdc,
      },
      params,
    );
    const signature = await new WeirClient(this.connection, admin, {
      programId: this.programId,
    }).send([instruction]);
    return { signature, tokenConfig, history, testPoolToken, testPoolUsdc };
  }

  /**
   * Build the owner-signed order transaction. The wallet signs it; the server
   * only prepares the bytes.
   */
  async prepareCreateMandate(
    params: CreateMandateParams,
  ): Promise<{ transaction: Transaction; mandate: PublicKey; authority: PublicKey }> {
    const owner = params.owner;
    const tokenConfig = tokenConfigPda(params.mint, this.programId)[0];
    const history = historyPda(params.mint, this.programId)[0];
    const [mandate] = mandatePda(owner, params.mint, this.programId);
    const [authority] = authorityPda(mandate, this.programId);
    const { blockhash } = await this.connection.getLatestBlockhash("confirmed");
    const transaction = new Transaction({ feePayer: owner, recentBlockhash: blockhash });
    transaction.add(
      createApproveInstruction(params.ownerToken, authority, owner, params.amount),
    );
    transaction.add(
      createMandateInstruction(
        {
          owner,
          config: this.configAddress,
          mint: params.mint,
          tokenConfig,
          history,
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
      ),
    );
    return { transaction, mandate, authority };
  }

  async ensureAta(owner: PublicKey, mint: PublicKey): Promise<PublicKey> {
    const payer = this.requirePayer();
    const ata = getAssociatedTokenAddressSync(mint, owner);
    const info = await this.connection.getAccountInfo(ata, "confirmed");
    if (info !== null) {
      return ata;
    }
    const instruction = createAssociatedTokenAccountIdempotentInstruction(
      payer.publicKey,
      ata,
      owner,
      mint,
    );
    await this.send([instruction]);
    return ata;
  }

  async observePrice(mint: PublicKey, priceUsd: bigint, depthUsd: bigint): Promise<string> {
    const payer = this.requirePayer();
    const instruction = observePriceInstruction(
      {
        payer: payer.publicKey,
        config: this.configAddress,
        tokenConfig: tokenConfigPda(mint, this.programId)[0],
        history: historyPda(mint, this.programId)[0],
      },
      priceUsd,
      depthUsd,
    );
    return this.send([instruction]);
  }

  async observePriceBatch(
    mint: PublicKey,
    priceUsd: bigint,
    depthUsd: bigint,
    count: number,
  ): Promise<string> {
    const payer = this.requirePayer();
    const instruction = observePriceInstruction(
      {
        payer: payer.publicKey,
        config: this.configAddress,
        tokenConfig: tokenConfigPda(mint, this.programId)[0],
        history: historyPda(mint, this.programId)[0],
      },
      priceUsd,
      depthUsd,
    );
    const instructions = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      ...Array.from({ length: Math.max(1, count) }, () => instruction),
    ];
    return this.send(instructions);
  }

  async syncMandates(mint: PublicKey, mandates: PublicKey[]): Promise<string> {
    const payer = this.requirePayer();
    const instruction = syncMandatesInstruction(
      {
        payer: payer.publicKey,
        config: this.configAddress,
        tokenConfig: tokenConfigPda(mint, this.programId)[0],
        history: historyPda(mint, this.programId)[0],
      },
      mandates,
    );
    return this.send([instruction]);
  }

  async executeTestPoolExit(params: TestPoolExitParams): Promise<string> {
    const payer = this.requirePayer();
    const global = await this.fetchGlobal();
    const tokenConfig = await this.fetchTokenConfig(params.mint);
    if (tokenConfig.route !== "testPool") {
      throw new Error(`token ${params.mint.toBase58()} is not configured for the test pool`);
    }
    const instruction = executeExitInstruction(
      {
        caller: payer.publicKey,
        config: this.configAddress,
        tokenConfig: tokenConfigPda(params.mint, this.programId)[0],
        history: historyPda(params.mint, this.programId)[0],
        mandate: mandatePda(params.owner, params.mint, this.programId)[0],
        owner: params.owner,
        authority: authorityPda(
          mandatePda(params.owner, params.mint, this.programId)[0],
          this.programId,
        )[0],
        ownerToken: params.ownerToken,
        destination: params.destination,
        testPoolToken: tokenConfig.testPoolToken,
        testPoolUsdc: tokenConfig.testPoolUsdc,
        treasury: global.treasury,
      },
      {
        mandateId: params.mandateId,
        quotedUsdcOut: params.quotedUsdcOut,
        trigger: params.trigger,
        routeData: new Uint8Array(),
      },
    );
    return this.send([instruction]);
  }

  async executeJupiterExit(params: JupiterExitParams): Promise<JupiterExitResult> {
    const payer = this.requirePayer();
    const global = await this.fetchGlobal();
    const tokenConfig = await this.fetchTokenConfig(params.mint);
    if (tokenConfig.route !== "jupiter") {
      throw new Error(`token ${params.mint.toBase58()} is not configured for Jupiter`);
    }
    if (!tokenConfig.jupiterProgram.equals(JUPITER_PROGRAM_ID)) {
      throw new Error(`token ${params.mint.toBase58()} pins an unexpected Jupiter program`);
    }
    await this.ensureAta(params.owner, global.usdcMint);

    const mandate = await this.fetchMandate(params.owner, params.mint);
    if (mandate.status !== "active") {
      throw new Error(`order ${params.mint.toBase58()} is ${mandate.status}`);
    }
    const authority = authorityPda(
      mandatePda(params.owner, params.mint, this.programId)[0],
      this.programId,
    )[0];

    const quote = await fetchJupiterBuild({
      inputMint: params.mint,
      outputMint: global.usdcMint,
      amount: mandate.amount,
      taker: params.owner,
      slippageBps: mandate.slippageBps,
      platformFeeBps: global.feeBps,
      feeAccount: global.treasury,
      destinationTokenAccount: params.destination,
      apiKey: this.jupiterApiKey,
      baseUrl: this.jupiterBaseUrl,
      dexes: this.jupiterDexes,
    });
    const route = prepareJupiterRoute(
      quote,
      params.owner,
      params.ownerToken,
      params.destination,
      global.treasury,
      authority,
    );
    const { blockhash, lastValidBlockHeight } =
      await this.connection.getLatestBlockhash("confirmed");
    const accounts: ExecuteExitAccounts = {
      caller: payer.publicKey,
      config: this.configAddress,
      tokenConfig: tokenConfigPda(params.mint, this.programId)[0],
      history: historyPda(params.mint, this.programId)[0],
      mandate: mandatePda(params.owner, params.mint, this.programId)[0],
      owner: params.owner,
      authority,
      ownerToken: params.ownerToken,
      destination: params.destination,
      testPoolToken: tokenConfig.testPoolToken,
      testPoolUsdc: tokenConfig.testPoolUsdc,
      treasury: global.treasury,
    };
    const transaction = buildJupiterExitTransaction({
      payer,
      blockhash,
      accounts,
      mandateId: mandate.mandateId,
      trigger: params.trigger,
      route,
    });
    const signature = await this.sendVersioned(transaction, blockhash, lastValidBlockHeight);
    return { signature, route, quote };
  }

  async prepareRevoke(
    owner: PublicKey,
    mint: PublicKey,
    ownerToken: PublicKey,
  ): Promise<{ transaction: Transaction; mandate: PublicKey }> {
    const mandate = mandatePda(owner, mint, this.programId)[0];
    const { blockhash } = await this.connection.getLatestBlockhash("confirmed");
    const transaction = new Transaction({ feePayer: owner, recentBlockhash: blockhash });
    transaction.add(revokeInstruction({ owner, mandate, ownerToken }));
    return { transaction, mandate };
  }

  async prepareClose(
    owner: PublicKey,
    mint: PublicKey,
    ownerToken: PublicKey,
  ): Promise<{ transaction: Transaction; mandate: PublicKey }> {
    const mandate = mandatePda(owner, mint, this.programId)[0];
    const { blockhash } = await this.connection.getLatestBlockhash("confirmed");
    const transaction = new Transaction({ feePayer: owner, recentBlockhash: blockhash });
    transaction.add(closeMandateInstruction({ owner, mandate, ownerToken }));
    return { transaction, mandate };
  }

  async expire(owner: PublicKey, mint: PublicKey): Promise<string> {
    const payer = this.requirePayer();
    const mandate = mandatePda(owner, mint, this.programId)[0];
    const instruction = expireInstruction({ caller: payer.publicKey, mandate });
    return this.send([instruction]);
  }

  async fetchGlobal(): Promise<GlobalConfigAccount> {
    const info = await this.connection.getAccountInfo(this.configAddress, "confirmed");
    if (info === null) {
      throw new Error(`global config ${this.configAddress.toBase58()} does not exist`);
    }
    if (!info.owner.equals(this.programId)) {
      throw new Error(`account ${this.configAddress.toBase58()} is not owned by the Weir program`);
    }
    return decodeGlobalConfig(info.data);
  }

  async fetchTokenConfig(mint: PublicKey): Promise<TokenConfigAccount> {
    const address = tokenConfigPda(mint, this.programId)[0];
    const info = await this.connection.getAccountInfo(address, "confirmed");
    if (info === null) {
      throw new Error(`token config ${address.toBase58()} does not exist for ${mint.toBase58()}`);
    }
    if (!info.owner.equals(this.programId)) {
      throw new Error(`account ${address.toBase58()} is not owned by the Weir program`);
    }
    return decodeTokenConfig(info.data);
  }

  async fetchHistory(mint: PublicKey): Promise<PriceHistoryAccount> {
    const address = historyPda(mint, this.programId)[0];
    const info = await this.connection.getAccountInfo(address, "confirmed");
    if (info === null) {
      throw new Error(`price history ${address.toBase58()} does not exist for ${mint.toBase58()}`);
    }
    if (!info.owner.equals(this.programId)) {
      throw new Error(`account ${address.toBase58()} is not owned by the Weir program`);
    }
    return decodePriceHistory(info.data);
  }

  async fetchMandate(owner: PublicKey, mint: PublicKey): Promise<MandateAccount> {
    const address = mandatePda(owner, mint, this.programId)[0];
    const info = await this.connection.getAccountInfo(address, "confirmed");
    if (info === null) {
      throw new Error(`order ${address.toBase58()} does not exist for ${owner.toBase58()}`);
    }
    if (!info.owner.equals(this.programId)) {
      throw new Error(`account ${address.toBase58()} is not owned by the Weir program`);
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

