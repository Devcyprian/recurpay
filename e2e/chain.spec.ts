import { Keypair } from "@stellar/stellar-sdk";
import { expect, test } from "@playwright/test";
import { fund, signerFor } from "../scripts/lib.js";
import { chain, deployment, usdc } from "./helpers.js";

test("people subscribing in the same moment do not get in each other's way", async () => {
  const plan = await chain.getPlan(deployment.demo.plans[0]!.id);
  const people = Array.from({ length: 15 }, () => Keypair.random());
  await Promise.all(people.map((p) => fund(deployment, chain, p.publicKey())));
  const { liveUntil } = await chain.expiryFor(plan.periodSecs * 2);
  const ids = await Promise.all(
    people.map(async (p) => {
      const input = { planId: plan.id, budget: plan.amount * 2n, liveUntil };
      const { value } = await chain.subscribe(p.publicKey(), input, signerFor(p));
      expect((await chain.getSubscription(value)).subscriber).toBe(p.publicKey());
      return value;
    }),
  );
  expect(new Set(ids).size).toBe(people.length);
});

test("one transaction straight after another is accepted", async () => {
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      const merchant = Keypair.random();
      await fund(deployment, chain, merchant.publicKey());
      const terms = { token: usdc.contractId, amount: 1n, periodSecs: 3600 };
      await chain.addTrustline(merchant.publicKey(), usdc, signerFor(merchant));
      // Two at once from one account are queued instead of colliding.
      const made = await Promise.all([1, 2].map(() => chain.createPlan(merchant.publicKey(), terms, signerFor(merchant))));
      expect(made[0]!.value).not.toBe(made[1]!.value);
    }),
  );
});
