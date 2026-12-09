import assert from "node:assert/strict";
import test from "node:test";

import { Keypair } from "@solana/web3.js";

import { executeExitInstruction } from "../src/guard-chain/encoding.ts";

function key(): ReturnType<typeof Keypair.generate>["publicKey"] {
  return Keypair.generate().publicKey;
}

test("the exit encoder carries the mandate id, the quote and the trigger price", () => {
  const instruction = executeExitInstruction(
    {
      keeper: key(),
      config: key(),
      tokenConfig: key(),
      price: key(),
      mandate: key(),
      owner: key(),
      authority: key(),
      ownerToken: key(),
      destination: key(),
      poolToken: key(),
      poolUsdc: key(),
    },
    { mandateId: 1n, quotedUsdcOut: 2n, triggerPrice: 3n },
  );

  assert.equal(instruction.data.length, 32);
  assert.equal(instruction.data.readBigUInt64LE(8), 1n);
  assert.equal(instruction.data.readBigUInt64LE(16), 2n);
  assert.equal(instruction.data.readBigInt64LE(24), 3n);
});