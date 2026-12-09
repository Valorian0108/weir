import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, PublicKey } from "@solana/web3.js";

import { decodeGlobalConfig, decodeMandate, type MandateStatus } from "../src/weir-chain/accounts.ts";
import {
  createMandateInstruction,
  encodeTokenParams,
  executeExitInstruction,
  initializeGlobalConfigInstruction,
  initializeTokenConfigInstruction,
  observePriceInstruction,
  syncMandatesInstruction,
} from "../src/weir-chain/encoding.ts";
import {
  INSTRUCTION_DISCRIMINATOR,
  ACCOUNT_DISCRIMINATOR,
  ACCOUNT_SIZE,
} from "../src/weir-chain/program.ts";

const key = (seed: number): PublicKey => Keypair.fromSeed(new Uint8Array(32).fill(seed)).publicKey;

test("the discriminator tables match the Rust instruction names", () => {
  assert.deepEqual(INSTRUCTION_DISCRIMINATOR.initializeGlobalConfig, [113, 216, 122, 131, 225, 209, 22, 55]);
  assert.deepEqual(INSTRUCTION_DISCRIMINATOR.executeExit, [130, 90, 198, 58, 73, 242, 0, 236]);
  assert.deepEqual(INSTRUCTION_DISCRIMINATOR.observePrice, [147, 178, 4, 21, 14, 213, 81, 159]);
  assert.deepEqual(INSTRUCTION_DISCRIMINATOR.syncMandates, [118, 141, 72, 175, 158, 172, 3, 126]);
  assert.deepEqual(ACCOUNT_DISCRIMINATOR.Mandate, [113, 216, 98, 159, 185, 63, 55, 18]);
});

test("the token params encode to 199 bytes", () => {
  const encoded = encodeTokenParams({
    primary: "scripted",
    fallback: "none",
    crossCheck: "none",
    pythFeedId: new Uint8Array(32),
    pythAccount: PublicKey.default,
    pool: PublicKey.default,
    poolKind: "raydiumAmmV4",
    quoteMint: key(9),
    quoteDecimals: 6,
    maxPriceAge: 180n,
    maxConfBps: 100,
    maxDivergenceBps: 200,
    depthFloorUsd: 25_000n * 1_000_000_000n,
    twapWindow: 300,
    minSamples: 10,
    capUsdc: 250n * 1_000_000n,
    route: "jupiter",
    jupiterProgram: key(10),
  });
  assert.equal(encoded.length, 199);
});

test("the instruction data lengths match the Borsh layout", () => {
  const admin = key(1);
  const config = key(2);
  const init = initializeGlobalConfigInstruction(
    { admin, config, usdcMint: key(3), treasury: key(4) },
    50,
  );
  assert.equal(init.data.length, 8 + 32 + 2);

  const tokenInit = initializeTokenConfigInstruction(
    {
      admin,
      config,
      mint: key(5),
      usdcMint: key(3),
      tokenConfig: key(6),
      history: key(7),
      testPoolToken: key(8),
      testPoolUsdc: key(9),
    },
    {
      primary: "scripted",
      fallback: "none",
      crossCheck: "none",
      pythFeedId: new Uint8Array(32),
      pythAccount: PublicKey.default,
      pool: PublicKey.default,
      poolKind: "raydiumAmmV4",
      quoteMint: key(3),
      quoteDecimals: 6,
      maxPriceAge: 180n,
      maxConfBps: 100,
      maxDivergenceBps: 200,
      depthFloorUsd: 25_000n * 1_000_000_000n,
      twapWindow: 300,
      minSamples: 10,
      capUsdc: 250n * 1_000_000n,
      route: "jupiter",
      jupiterProgram: key(10),
    },
  );
  assert.equal(tokenInit.data.length, 8 + 199);

  const create = createMandateInstruction(
    {
      owner: key(1),
      config,
      mint: key(5),
      tokenConfig: key(6),
      history: key(7),
      mandate: key(11),
      authority: key(12),
      ownerToken: key(13),
      destination: key(14),
    },
    { amount: 2_000n, stopBps: 2_000, liquidityDropBps: 3_000, slippageBps: 500, expiry: 1_800_000_000n },
  );
  assert.equal(create.data.length, 8 + 8 + 2 + 2 + 2 + 8);

  const observe = observePriceInstruction(
    { payer: key(1), config, tokenConfig: key(6), history: key(7) },
    123_600_000n,
    100_000_000_000_000n,
  );
  assert.equal(observe.data.length, 8 + 8 + 8);

  const sync = syncMandatesInstruction(
    { payer: key(1), config, tokenConfig: key(6), history: key(7) },
    [key(11), key(15)],
  );
  assert.equal(sync.keys.length, 4 + 2);
  assert.equal(sync.keys[4].isWritable, true);

  const exit = executeExitInstruction(
    {
      caller: key(1),
      config,
      tokenConfig: key(6),
      history: key(7),
      mandate: key(11),
      owner: key(16),
      authority: key(12),
      ownerToken: key(13),
      destination: key(14),
      testPoolToken: key(17),
      testPoolUsdc: key(18),
      treasury: key(4),
    },
    { mandateId: 42n, quotedUsdcOut: 0n, trigger: 0, routeData: new Uint8Array([1, 2, 3]) },
    [{ pubkey: key(10), isSigner: false, isWritable: false }],
  );
  assert.equal(exit.data.length, 8 + 8 + 8 + 1 + 4 + 3);
  assert.equal(exit.keys.length, 13 + 1);
});

test("the global config decoder reads the Rust field order", () => {
  const data = Buffer.alloc(ACCOUNT_SIZE.globalConfig);
  Buffer.from(ACCOUNT_DISCRIMINATOR.GlobalConfig).copy(data, 0);
  key(1).toBuffer().copy(data, 8);
  key(2).toBuffer().copy(data, 40);
  key(3).toBuffer().copy(data, 72);
  data[104] = 6;
  data.writeUInt16LE(50, 105);
  data[107] = 0;
  data[108] = 255;
  const decoded = decodeGlobalConfig(data);
  assert.ok(decoded.admin.equals(key(1)));
  assert.ok(decoded.treasury.equals(key(2)));
  assert.ok(decoded.usdcMint.equals(key(3)));
  assert.equal(decoded.usdcDecimals, 6);
  assert.equal(decoded.feeBps, 50);
  assert.equal(decoded.paused, false);
  assert.equal(decoded.bump, 255);
});

test("the mandate decoder reads the Rust field order", () => {
  const data = Buffer.alloc(ACCOUNT_SIZE.mandate);
  Buffer.from(ACCOUNT_DISCRIMINATOR.Mandate).copy(data, 0);
  let offset = 8;
  for (const seed of [1, 2, 3, 4]) {
    key(seed).toBuffer().copy(data, offset);
    offset += 32;
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  view.setBigUint64(offset, 2_000n, true);
  offset += 8;
  view.setUint16(offset, 2_000, true);
  offset += 2;
  view.setUint16(offset, 3_000, true);
  offset += 2;
  view.setUint16(offset, 500, true);
  offset += 2;
  view.setBigUint64(offset, 42n, true);
  offset += 8;
  view.setBigInt64(offset, 1_800_000_000n, true);
  offset += 8;
  view.setBigInt64(offset, 1_800_604_800n, true);
  offset += 8;
  data[offset] = 1;
  offset += 1;
  view.setBigUint64(offset, 123_600_000n, true);
  offset += 8;
  const decoded = decodeMandate(data);
  assert.ok(decoded.owner.equals(key(1)));
  assert.ok(decoded.ownerToken.equals(key(2)));
  assert.ok(decoded.tokenMint.equals(key(3)));
  assert.ok(decoded.destination.equals(key(4)));
  assert.equal(decoded.amount, 2_000n);
  assert.equal(decoded.stopBps, 2_000);
  assert.equal(decoded.liquidityDropBps, 3_000);
  assert.equal(decoded.slippageBps, 500);
  assert.equal(decoded.mandateId, 42n);
  assert.equal(decoded.status satisfies MandateStatus, "exited");
  assert.equal(decoded.highTwapUsd, 123_600_000n);
});