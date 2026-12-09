import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Keypair,
  MessageV0,
  PublicKey,
  VersionedTransaction,
} from "@solana/web3.js";
import type { Blockhash } from "@solana/web3.js";

import { JUPITER_PROGRAM_ID } from "./program.ts";
import { executeExitInstruction, type ExecuteExitAccounts, type RouteAccountMeta } from "./encoding.ts";

export const JUPITER_BUILD_URL = "https://api.jup.ag/swap/v2/build";
export const DEFAULT_COMPUTE_UNIT_LIMIT = 1_400_000;

export interface JupiterAccountMeta {
  pubkey: string;
  isSigner: boolean;
  isWritable: boolean;
}

export interface JupiterInstruction {
  programId: string;
  accounts: JupiterAccountMeta[];
  data: string;
}

export interface JupiterRouteStep {
  percent: number;
  bps: number;
  swapInfo: {
    ammKey: string;
    label: string;
    inputMint: string;
    outputMint: string;
    inAmount: string;
    outAmount: string;
  };
}

export interface JupiterBuildResponse {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  routePlan: JupiterRouteStep[];
  swapInstruction: JupiterInstruction;
  setupInstructions: JupiterInstruction[];
  cleanupInstruction: JupiterInstruction | null;
  otherInstructions: JupiterInstruction[];
  addressesByLookupTableAddress: Record<string, string[]> | null;
  transactionVersion?: string;
  [key: string]: unknown;
}

export interface JupiterBuildParams {
  inputMint: PublicKey;
  outputMint: PublicKey;
  amount: bigint;
  taker: PublicKey;
  slippageBps: number;
  platformFeeBps: number;
  feeAccount: PublicKey;
  destinationTokenAccount: PublicKey;
  maxAccounts?: number;
  maxBytes?: number;
  dexes?: string;
  restrictIntermediateTokens?: boolean;
  wrapAndUnwrapSol?: boolean;
  apiKey?: string;
  baseUrl?: string;
}

export function jupiterBuildUrl(params: JupiterBuildParams): string {
  const query = new URLSearchParams({
    inputMint: params.inputMint.toBase58(),
    outputMint: params.outputMint.toBase58(),
    amount: params.amount.toString(),
    taker: params.taker.toBase58(),
    slippageBps: String(params.slippageBps),
    platformFeeBps: String(params.platformFeeBps),
    feeAccount: params.feeAccount.toBase58(),
    destinationTokenAccount: params.destinationTokenAccount.toBase58(),
    maxAccounts: String(params.maxAccounts ?? 64),
    maxBytes: String(params.maxBytes ?? 900),
    wrapAndUnwrapSol: String(params.wrapAndUnwrapSol ?? false),
  });
  if (params.dexes) {
    query.set("dexes", params.dexes);
  }
  if (params.restrictIntermediateTokens ?? true) {
    query.set("restrictIntermediateTokens", "true");
  }
  return `${params.baseUrl ?? JUPITER_BUILD_URL}?${query.toString()}`;
}

export async function fetchJupiterBuild(params: JupiterBuildParams): Promise<JupiterBuildResponse> {
  const url = jupiterBuildUrl(params);
  const headers: Record<string, string> = {};
  if (params.apiKey) {
    headers["x-api-key"] = params.apiKey;
  }
  const response = await fetch(url, { headers });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Jupiter build failed with HTTP ${response.status}: ${body.slice(0, 300)}`);
  }
  const build = (await response.json()) as JupiterBuildResponse;
  validateJupiterBuild(build, params);
  return build;
}

export function validateJupiterBuild(build: JupiterBuildResponse, params: JupiterBuildParams): void {
  if (build.swapInstruction.programId !== JUPITER_PROGRAM_ID.toBase58()) {
    throw new Error(
      `route program ${build.swapInstruction.programId} is not the pinned Jupiter program`,
    );
  }
  if (build.inputMint !== params.inputMint.toBase58()) {
    throw new Error(`route input mint ${build.inputMint} does not match ${params.inputMint.toBase58()}`);
  }
  if (build.outputMint !== params.outputMint.toBase58()) {
    throw new Error(`route output mint ${build.outputMint} does not match ${params.outputMint.toBase58()}`);
  }
  if (build.inAmount !== params.amount.toString()) {
    throw new Error(`route amount ${build.inAmount} does not match ${params.amount.toString()}`);
  }
  if (!build.swapInstruction.data) {
    throw new Error("route has no swap instruction data");
  }
  if (!Array.isArray(build.swapInstruction.accounts) || build.swapInstruction.accounts.length === 0) {
    throw new Error("route has no swap instruction accounts");
  }
}

export interface PreparedJupiterRoute {
  routeData: Uint8Array;
  remaining: RouteAccountMeta[];
  lookupTables: AddressLookupTableAccount[];
  grossOut: bigint;
  minimumOut: bigint;
  routeLabels: string[];
}

export function lookupTablesFromBuild(build: JupiterBuildResponse): AddressLookupTableAccount[] {
  const tables = build.addressesByLookupTableAddress;
  if (!tables) {
    return [];
  }
  return Object.entries(tables).map(
    ([key, addresses]) =>
      new AddressLookupTableAccount({
        key: new PublicKey(key),
        state: {
          deactivationSlot: BigInt("18446744073709551615"),
          lastExtendedSlot: 0,
          lastExtendedSlotStartIndex: 0,
          addresses: addresses.map((address) => new PublicKey(address)),
        },
      }),
  );
}

/**
 * Replace the holder in the Jupiter account list with the order authority PDA.
 * The holder is the transfer authority in the API output, but only the PDA can
 * sign inside the weir CPI. The PDA is the delegate on the holder's token
 * account, so the SPL transfer inside Jupiter is allowed.
 */
export function prepareJupiterRoute(
  build: JupiterBuildResponse,
  owner: PublicKey,
  ownerToken: PublicKey,
  destination: PublicKey,
  treasury: PublicKey,
  authority: PublicKey,
): PreparedJupiterRoute {
  const ownerKey = owner.toBase58();
  const accounts = build.swapInstruction.accounts;
  const replacements = accounts.filter(
    (account) => account.pubkey === ownerKey && account.isSigner,
  ).length;
  if (replacements === 0) {
    throw new Error("route does not use the holder as a signer; refusing to guess the authority slot");
  }

  const remaining: RouteAccountMeta[] = [
    { pubkey: JUPITER_PROGRAM_ID, isSigner: false, isWritable: false },
    ...accounts.map((account) => ({
      pubkey:
        account.pubkey === ownerKey && account.isSigner
          ? authority
          : new PublicKey(account.pubkey),
      isSigner: false,
      isWritable: account.isWritable,
    })),
  ];

  const hasKey = (key: PublicKey, writable: boolean): boolean =>
    accounts.some(
      (account) =>
        account.pubkey === key.toBase58() && (!writable || account.isWritable),
    );
  if (!hasKey(ownerToken, true)) {
    throw new Error("route does not write the holder token account");
  }
  if (!hasKey(destination, true)) {
    throw new Error("route does not write the holder USDC account");
  }
  if (!hasKey(treasury, true)) {
    throw new Error("route does not write the treasury fee account");
  }

  return {
    routeData: Buffer.from(build.swapInstruction.data, "base64"),
    remaining,
    lookupTables: lookupTablesFromBuild(build),
    grossOut: BigInt(build.outAmount),
    minimumOut: BigInt(build.otherAmountThreshold),
    routeLabels: build.routePlan.map((step) => step.swapInfo.label),
  };
}

export interface JupiterExitTransactionParams {
  payer: Keypair;
  blockhash: Blockhash;
  accounts: ExecuteExitAccounts;
  mandateId: bigint;
  trigger: number;
  route: PreparedJupiterRoute;
  computeUnitLimit?: number;
}

export function buildJupiterExitTransaction(
  params: JupiterExitTransactionParams,
): VersionedTransaction {
  const message = buildJupiterExitMessage({
    payer: params.payer.publicKey,
    blockhash: params.blockhash,
    accounts: params.accounts,
    mandateId: params.mandateId,
    trigger: params.trigger,
    route: params.route,
    computeUnitLimit: params.computeUnitLimit,
  });
  const transaction = new VersionedTransaction(message);
  transaction.sign([params.payer]);
  return transaction;
}

export interface JupiterExitSizeParams {
  payer: PublicKey;
  blockhash: Blockhash;
  accounts: ExecuteExitAccounts;
  mandateId: bigint;
  trigger: number;
  route: PreparedJupiterRoute;
  computeUnitLimit?: number;
}

/**
 * Build the same message without signing, for size and signer checks in tests.
 */
export function buildJupiterExitMessage(params: JupiterExitSizeParams): MessageV0 {
  const instruction = executeExitInstruction(
    params.accounts,
    {
      mandateId: params.mandateId,
      quotedUsdcOut: 0n,
      trigger: params.trigger,
      routeData: params.route.routeData,
    },
    params.route.remaining,
  );
  return MessageV0.compile({
    payerKey: params.payer,
    instructions: [
      
      ComputeBudgetProgram.setComputeUnitLimit({
        units: params.computeUnitLimit ?? DEFAULT_COMPUTE_UNIT_LIMIT,
      }),
      instruction,
    ],
    recentBlockhash: params.blockhash,
    addressLookupTableAccounts: params.route.lookupTables,
  });
}
