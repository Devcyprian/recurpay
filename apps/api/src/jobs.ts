import { RecurPayClient, type Signer } from "@recurpay/sdk";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import type { Config } from "./config.js";
import { withLock, type Db } from "./db.js";
import { indexOnce } from "./indexer.js";
import { keepOnce } from "./keeper.js";
import { deliverOnce } from "./webhooks.js";

export interface Log {
  info(data: object, message: string): void;
  error(data: object, message: string): void;
}

export function makeJobs(config: Config, db: Db, log: Log) {
  const client = new RecurPayClient(config.deployment);
  const sign: Signer = async (xdr, { networkPassphrase }) => {
    const tx = TransactionBuilder.fromXDR(xdr, networkPassphrase);
    tx.sign(config.keeper);
    return tx.toXDR();
  };
  return {
    client,
    index: () => indexOnce(db, client, config.deployment),
    keep: async () => {
      const results = (await keepOnce(db, client, config.keeper.publicKey(), sign)) ?? [];
      for (const r of results) log[r.outcome === "error" ? "error" : "info"](r, "keeper");
      return results.length;
    },
    /** Pay the contract's own rent, so that no subscriber ever has to. */
    extend: async () => {
      const sent = await withLock(db, "keeper", () => client.extendContract(config.keeper.publicKey(), sign));
      if (sent) log.info({ hash: sent.hash }, "extended the contract's storage");
    },
    deliver: () => deliverOnce(db, config.webhookAllowPrivate),
  };
}
