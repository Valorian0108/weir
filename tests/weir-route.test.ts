import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Keypair, PublicKey } from "@solana/web3.js";

import { authorityPda, globalConfigPda, historyPda, mandatePda, tokenConfigPda } from "../src/weir-chain/pdas.ts";
import {
  buildJupiterExitMessage,
  buildJupiterExitTransaction,
  prepareJupiterRoute,
} from "../src/weir-chain/route.ts";
import type { ExecuteExitAccounts } from "../src/weir-chain/encoding.ts";

const WIF = new PublicKey("EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm");
const BLOCKHASH = "11111111111111111111111111111111" as never;

interface Fixture {
  owner: string;
  ownerWifAta: string;
  ownerUsdcAta: string;
  treasury: string;
  build: {
    swapInstruction: {
      programId: string;
      accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
      data: string;
    };
    addressesByLookupTableAddress: Record<string, string[]> | null;
    outAmount: string;
    otherAmountThreshold: string;
    routePlan: { swapInfo: { label: string } }[];
  };
}

function loadFixture(): Fixture {
  return JSON.parse(
    readFileSync(join(process.cwd(), "programs/weir/tests/fixtures/jupiter-fork-route.json"), "utf8"),
  ) as Fixture;
}

test("the real Jupiter route builds a one-signer message under the packet limit", () => {
  const fixture = loadFixture();
  const owner = new PublicKey(fixture.owner);
  const ownerWifAta = new PublicKey(fixture.ownerWifAta);
  const ownerUsdcAta = new PublicKey(fixture.ownerUsdcAta);
  const treasury = new PublicKey(fixture.treasury);
  const mandate = mandatePda(owner, WIF)[0];
  const authority = authorityPda(mandate)[0];
  const keeper = Keypair.generate();

  const route = prepareJupiterRoute(
    fixture.build as never,
    owner,
    ownerWifAta,
    ownerUsdcAta,
    treasury,
    authority,
  );

  assert.equal(route.remaining.length, 1 + fixture.build.swapInstruction.accounts.length);
  const authorityIndex = route.remaining.findIndex((account) => account.pubkey.equals(authority));
  assert.ok(authorityIndex > 0, "the authority must replace the holder");
  assert.equal(route.remaining[authorityIndex].isSigner, false, "the outer authority meta must not sign");
  assert.ok(
    route.remaining.every((account) => !account.pubkey.equals(owner)),
    "the holder must not remain in the Jupiter account list",
  );
  assert.deepEqual(
    Buffer.from(route.routeData).toString("hex"),
    Buffer.from(fixture.build.swapInstruction.data, "base64").toString("hex"),
  );

  const accounts: ExecuteExitAccounts = {
    caller: keeper.publicKey,
    config: globalConfigPda()[0],
    tokenConfig: tokenConfigPda(WIF)[0],
    history: historyPda(WIF)[0],
    mandate,
    owner,
    authority,
    ownerToken: ownerWifAta,
    destination: ownerUsdcAta,
    testPoolToken: new PublicKey("11111111111111111111111111111111"),
    testPoolUsdc: new PublicKey("11111111111111111111111111111111"),
    treasury,
  };
  const message = buildJupiterExitMessage({
    payer: keeper.publicKey,
    blockhash: BLOCKHASH,
    accounts,
    mandateId: 42n,
    trigger: 0,
    route,
  });

  const serialized = message.serialize();
  assert.ok(serialized.length <= 1232, `message is ${serialized.length} bytes, over the limit`);
  assert.equal(message.header.numRequiredSignatures, 1, "only the keeper signs");
  const signers = message.staticAccountKeys.slice(0, message.header.numRequiredSignatures);
  assert.ok(signers.some((key) => key.equals(keeper.publicKey)));
  assert.ok(signers.every((key) => !key.equals(owner)), "the holder must not sign");

  const transaction = buildJupiterExitTransaction({
    payer: keeper,
    blockhash: BLOCKHASH,
    accounts,
    mandateId: 42n,
    trigger: 0,
    route,
  });
  console.log("sizes", {
    message: serialized.length,
    staticKeys: message.staticAccountKeys.length,
    lookupAddresses: message.addressTableLookups.map(
      (lookup) => lookup.writableIndexes.length + lookup.readonlyIndexes.length,
    ),
    transaction: transaction.serialize().length,
  });
  assert.equal(transaction.signatures.length, 1);
  assert.ok(transaction.serialize().length <= 1232, "the signed transaction must fit");
});

test("the route builder refuses a route without the holder signer", () => {
  const fixture = loadFixture();
  const owner = new PublicKey(fixture.owner);
  const ownerWifAta = new PublicKey(fixture.ownerWifAta);
  const ownerUsdcAta = new PublicKey(fixture.ownerUsdcAta);
  const treasury = new PublicKey(fixture.treasury);
  const authority = authorityPda(mandatePda(owner, WIF)[0])[0];
  const build = structuredClone(fixture.build) as Fixture["build"];
  for (const account of build.swapInstruction.accounts) {
    if (account.pubkey === fixture.owner) {
      account.isSigner = false;
    }
  }
  assert.throws(
    () => prepareJupiterRoute(build as never, owner, ownerWifAta, ownerUsdcAta, treasury, authority),
    /does not use the holder as a signer/,
  );
});

test("the route builder refuses a route that does not pay the treasury", () => {
  const fixture = loadFixture();
  const owner = new PublicKey(fixture.owner);
  const ownerWifAta = new PublicKey(fixture.ownerWifAta);
  const ownerUsdcAta = new PublicKey(fixture.ownerUsdcAta);
  const authority = authorityPda(mandatePda(owner, WIF)[0])[0];
  const wrongTreasury = Keypair.generate().publicKey;
  assert.throws(
    () =>
      prepareJupiterRoute(
        fixture.build as never,
        owner,
        ownerWifAta,
        ownerUsdcAta,
        wrongTreasury,
        authority,
      ),
    /does not write the treasury fee account/,
  );
});