import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Keypair, PublicKey } from "@solana/web3.js";

import {
  decodeConfig,
  decodeMandate,
  parseExitReceipt,
  type ConfigAccount,
  type MandateAccount,
} from "../src/chain/accounts.ts";
import {
  createMandateInstruction,
  executeExitInstruction,
  initializeConfigInstruction,
  revokeInstruction,
} from "../src/chain/encoding.ts";
import { authorityPda, configPda, mandatePda } from "../src/chain/pdas.ts";
import {
  ACCOUNT_DISCRIMINATOR,
  ACCOUNT_SIZE,
  BPS_DENOMINATOR,
  EVENT_DISCRIMINATOR,
  INSTRUCTION_DISCRIMINATOR,
  PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "../src/chain/program.ts";

interface IdlAccount {
  name: string;
  writable?: boolean;
  signer?: boolean;
}

interface IdlInstruction {
  name: string;
  accounts: IdlAccount[];
}

interface Idl {
  address: string;
  instructions: IdlInstruction[];
  accounts: Array<{ name: string }>;
  events: Array<{ name: string }>;
}

const idl = JSON.parse(
  readFileSync(new URL("../idl/vault.json", import.meta.url), "utf8"),
) as Idl;

const anchorToml = readFileSync(new URL("../Anchor.toml", import.meta.url), "utf8");

function hashDiscriminator(preimage: string): Buffer {
  return createHash("sha256").update(preimage).digest().subarray(0, 8);
}

function camel(name: string): string {
  return name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function key(seed: number): PublicKey {
  return Keypair.fromSeed(new Uint8Array(32).fill(seed)).publicKey;
}

function instructionBuilders(): Record<
  string,
  { instruction: ReturnType<typeof revokeInstruction>; keys: Record<string, PublicKey> }
> {
  const owner = key(1);
  const config = key(2);
  const mandate = key(3);
  const authority = key(4);
  const ownerToken = key(5);
  const destination = key(6);
  const poolToken = key(7);
  const poolUsdc = key(8);
  const keeper = key(9);

  const initialize = initializeConfigInstruction(
    { admin: owner, config },
    {
      tokenMint: key(10),
      usdcMint: key(11),
      poolToken,
      poolUsdc,
      keeper,
      capAmount: 1n,
      mockRateNumerator: 1n,
      mockRateDenominator: 1n,
    },
  );
  const create = createMandateInstruction(
    { owner, config, mandate, authority, ownerToken, destination },
    { amount: 1n, stopBps: 2000, liquidityDropBps: 3000, slippageBps: 500, expiry: 1n },
  );
  const exit = executeExitInstruction(
    { config, mandate, owner, keeper, authority, ownerToken, destination, poolToken, poolUsdc },
    { minOut: 1n },
  );
  const revoke = revokeInstruction({ mandate, owner });

  return {
    initialize_config: {
      instruction: initialize,
      keys: { admin: owner, config, system_program: SYSTEM_PROGRAM_ID },
    },
    create_mandate: {
      instruction: create,
      keys: {
        owner,
        config,
        mandate,
        authority,
        owner_token: ownerToken,
        destination,
        token_program: TOKEN_PROGRAM_ID,
        system_program: SYSTEM_PROGRAM_ID,
      },
    },
    execute_exit: {
      instruction: exit,
      keys: {
        config,
        mandate,
        owner,
        keeper,
        authority,
        owner_token: ownerToken,
        destination,
        pool_token: poolToken,
        pool_usdc: poolUsdc,
        token_program: TOKEN_PROGRAM_ID,
      },
    },
    revoke: { instruction: revoke, keys: { mandate, owner } },
  };
}

test("program id matches the IDL and Anchor.toml", () => {
  assert.equal(PROGRAM_ID.toBase58(), idl.address);
  const match = anchorToml.match(/^vault = "([^"]+)"$/m);
  assert.ok(match, "Anchor.toml does not declare the vault program id");
  assert.equal(PROGRAM_ID.toBase58(), match[1]);
});

test("every instruction discriminator is derived from its name and matches the IDL", () => {
  const expected: Record<string, readonly number[]> = {
    initialize_config: INSTRUCTION_DISCRIMINATOR.initializeConfig,
    create_mandate: INSTRUCTION_DISCRIMINATOR.createMandate,
    execute_exit: INSTRUCTION_DISCRIMINATOR.executeExit,
    revoke: INSTRUCTION_DISCRIMINATOR.revoke,
  };
  for (const instruction of idl.instructions) {
    const constant = expected[instruction.name];
    assert.ok(constant, `no client constant for ${instruction.name}`);
    assert.deepEqual(
      [...hashDiscriminator(`global:${instruction.name}`)],
      [...constant],
      `${instruction.name} constant does not match sha256("global:${instruction.name}")`,
    );
    const idlDiscriminator = (
      instruction as IdlInstruction & { discriminator: number[] }
    ).discriminator;
    assert.deepEqual([...constant], idlDiscriminator, `${instruction.name} drifted from the IDL`);
  }
  assert.equal(idl.instructions.length, Object.keys(expected).length);
});

test("every account discriminator and the event discriminator match the IDL", () => {
  for (const account of idl.accounts) {
    const constant = ACCOUNT_DISCRIMINATOR[account.name as keyof typeof ACCOUNT_DISCRIMINATOR];
    assert.ok(constant, `no client constant for account ${account.name}`);
    assert.deepEqual(
      [...hashDiscriminator(`account:${account.name}`)],
      [...constant],
      `${account.name} does not match sha256("account:${account.name}")`,
    );
    const idlDiscriminator = (
      account as { name: string; discriminator: number[] }
    ).discriminator;
    assert.deepEqual([...constant], idlDiscriminator, `${account.name} drifted from the IDL`);
  }
  for (const event of idl.events) {
    const constant = EVENT_DISCRIMINATOR[event.name as keyof typeof EVENT_DISCRIMINATOR];
    assert.ok(constant, `no client constant for event ${event.name}`);
    assert.deepEqual(
      [...hashDiscriminator(`event:${event.name}`)],
      [...constant],
      `${event.name} does not match sha256("event:${event.name}")`,
    );
    const idlDiscriminator = (
      event as { name: string; discriminator: number[] }
    ).discriminator;
    assert.deepEqual([...constant], idlDiscriminator, `${event.name} drifted from the IDL`);
  }
});

test("built instructions carry the same accounts, flags and order as the IDL", () => {
  const built = instructionBuilders();
  for (const instruction of idl.instructions) {
    const sample = built[instruction.name];
    assert.ok(sample, `no builder for ${instruction.name}`);
    assert.equal(
      sample.instruction.programId.toBase58(),
      idl.address,
      `${instruction.name} targets the wrong program`,
    );
    assert.equal(
      sample.instruction.keys.length,
      instruction.accounts.length,
      `${instruction.name} account count does not match the IDL`,
    );
    instruction.accounts.forEach((account, index) => {
      const expected = sample.keys[account.name];
      assert.ok(expected, `${instruction.name} has no sample key named ${account.name}`);
      const meta = sample.instruction.keys[index];
      assert.equal(
        meta.pubkey.toBase58(),
        expected.toBase58(),
        `${instruction.name} account ${index} is ${account.name}, but the builder put another key there`,
      );
      assert.equal(
        meta.isSigner,
        Boolean(account.signer),
        `${instruction.name} account ${account.name} signer flag drifted`,
      );
      assert.equal(
        meta.isWritable,
        Boolean(account.writable),
        `${instruction.name} account ${account.name} writable flag drifted`,
      );
    });
  }
});

test("PDAs are deterministic, seed-bound and distinct", () => {
  const owner = key(21);
  const mint = key(22);
  const [config, configBump] = configPda();
  assert.deepEqual(configPda(), [config, configBump]);
  const [mandate, mandateBump] = mandatePda(owner, mint);
  assert.deepEqual(mandatePda(owner, mint), [mandate, mandateBump]);
  assert.notEqual(mandate.toBase58(), config.toBase58());
  assert.notEqual(mandatePda(key(23), mint)[0].toBase58(), mandate.toBase58());
  assert.notEqual(mandatePda(owner, key(24))[0].toBase58(), mandate.toBase58());
  const [authority] = authorityPda(mandate);
  assert.notEqual(authority.toBase58(), mandate.toBase58());
  assert.deepEqual(authorityPda(mandate)[0], authority);
});

function configBuffer(values: ConfigAccount): Buffer {
  const buffer = Buffer.alloc(ACCOUNT_SIZE.config);
  Buffer.from(ACCOUNT_DISCRIMINATOR.Config).copy(buffer, 0);
  values.admin.toBuffer().copy(buffer, 8);
  values.keeper.toBuffer().copy(buffer, 40);
  values.tokenMint.toBuffer().copy(buffer, 72);
  values.usdcMint.toBuffer().copy(buffer, 104);
  values.poolToken.toBuffer().copy(buffer, 136);
  values.poolUsdc.toBuffer().copy(buffer, 168);
  buffer.writeBigUInt64LE(values.capAmount, 200);
  buffer.writeBigUInt64LE(values.mockRateNumerator, 208);
  buffer.writeBigUInt64LE(values.mockRateDenominator, 216);
  buffer.writeUInt8(values.bump, 224);
  return buffer;
}

function mandateBuffer(values: MandateAccount): Buffer {
  const buffer = Buffer.alloc(ACCOUNT_SIZE.mandate);
  Buffer.from(ACCOUNT_DISCRIMINATOR.Mandate).copy(buffer, 0);
  values.owner.toBuffer().copy(buffer, 8);
  values.ownerToken.toBuffer().copy(buffer, 40);
  values.tokenMint.toBuffer().copy(buffer, 72);
  values.usdcMint.toBuffer().copy(buffer, 104);
  buffer.writeBigUInt64LE(values.amount, 136);
  values.destination.toBuffer().copy(buffer, 144);
  buffer.writeUInt16LE(values.stopBps, 176);
  buffer.writeUInt16LE(values.liquidityDropBps, 178);
  buffer.writeUInt16LE(values.slippageBps, 180);
  buffer.writeBigInt64LE(values.expiry, 182);
  buffer.writeBigInt64LE(values.createdAt, 190);
  buffer.writeUInt8(["active", "exited", "revoked"].indexOf(values.status), 198);
  buffer.writeUInt8(values.bump, 199);
  return buffer;
}

test("a Config account decodes field for field", () => {
  const values: ConfigAccount = {
    admin: key(31),
    keeper: key(32),
    tokenMint: key(33),
    usdcMint: key(34),
    poolToken: key(35),
    poolUsdc: key(36),
    capAmount: 10_000_000_000n,
    mockRateNumerator: 1n,
    mockRateDenominator: 1n,
    bump: 254,
  };
  assert.deepEqual(decodeConfig(configBuffer(values)), values);
});

test("a Mandate account decodes field for field, including status", () => {
  const values: MandateAccount = {
    owner: key(41),
    ownerToken: key(42),
    tokenMint: key(43),
    usdcMint: key(44),
    amount: 5_000_000_000n,
    destination: key(45),
    stopBps: 2000,
    liquidityDropBps: 3000,
    slippageBps: 500,
    expiry: 1_800_000_000n,
    createdAt: 1_799_000_000n,
    status: "exited",
    bump: 253,
  };
  assert.deepEqual(decodeMandate(mandateBuffer(values)), values);
});

test("decoders refuse the wrong account type and short data", () => {
  const mandateBytes = mandateBuffer({
    owner: key(51),
    ownerToken: key(52),
    tokenMint: key(53),
    usdcMint: key(54),
    amount: 1n,
    destination: key(55),
    stopBps: 1,
    liquidityDropBps: 1,
    slippageBps: 1,
    expiry: 1n,
    createdAt: 1n,
    status: "active",
    bump: 1,
  });
  assert.throws(() => decodeConfig(mandateBytes), /discriminator mismatch/);
  assert.throws(() => decodeMandate(mandateBytes.subarray(0, 100)), /expected at least/);
});

test("an ExitExecuted event decodes from a program log line", () => {
  const receipt = {
    mandate: key(61),
    owner: key(62),
    amountIn: 5_000_000_000n,
    amountOut: 4_900_000_000n,
    minOut: 4_750_000_000n,
    timestamp: 1_799_123_456n,
  };
  const payload = Buffer.alloc(104);
  Buffer.from(EVENT_DISCRIMINATOR.ExitExecuted).copy(payload, 0);
  receipt.mandate.toBuffer().copy(payload, 8);
  receipt.owner.toBuffer().copy(payload, 40);
  payload.writeBigUInt64LE(receipt.amountIn, 72);
  payload.writeBigUInt64LE(receipt.amountOut, 80);
  payload.writeBigUInt64LE(receipt.minOut, 88);
  payload.writeBigInt64LE(receipt.timestamp, 96);
  const logs = [
    "Program log: Instruction: ExecuteExit",
    `Program data: ${payload.toString("base64")}`,
    "Program log: Instruction: Transfer",
  ];
  assert.deepEqual(parseExitReceipt(logs), receipt);

  const unrelated = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(parseExitReceipt([`Program data: ${unrelated.toString("base64")}`]), null);
  assert.equal(parseExitReceipt(null), null);
});

test("basis points denominator is the one the program uses", () => {
  assert.equal(BPS_DENOMINATOR, 10_000);
});