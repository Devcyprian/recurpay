import { loadConfig } from "./config.js";
import { openDb, prepareDb } from "./db.js";
import { makeJobs } from "./jobs.js";
import { buildServer } from "./server.js";

const config = loadConfig();
const db = openDb(config.databaseUrl);
await prepareDb(db, config.deployment);

const jobs = makeJobs(config, db, {
  info: (data, message) => app.log.info(data, message),
  error: (data, message) => app.log.error(data, message),
});
const app = await buildServer({ config, db, accounts: jobs.client.server });
// A dropped idle connection is replaced by the pool; it must not end the process.
db.on("error", (error) => app.log.error(error, "database connection lost"));

let stopping = false;
const running: Promise<void>[] = [];

/** Run a job again and again, with a pause in between. One failure never stops the loop. */
async function every(ms: number, name: string, job: () => Promise<unknown>) {
  while (!stopping) {
    try {
      await job();
    } catch (error) {
      app.log.error(error, `${name} failed`);
    }
    await new Promise((resolve) => setTimeout(resolve, ms));
  }
}

let extendAt = 0;
async function keep() {
  if (Date.now() >= extendAt) {
    extendAt = Date.now() + 3_600_000;
    await jobs.extend().catch((error) => app.log.error(error, "could not extend the contract's storage"));
  }
  await jobs.keep();
}

if (config.role !== "worker") await app.listen({ host: config.host, port: config.port });
if (config.role !== "api") {
  app.log.info(`Keeper account ${config.keeper.publicKey()}`);
  running.push(every(2000, "indexer", jobs.index), every(5000, "keeper", keep), every(1000, "webhooks", jobs.deliver));
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    stopping = true;
    await app.close();
    await Promise.all(running);
    await db.end();
    process.exit(0);
  });
}
