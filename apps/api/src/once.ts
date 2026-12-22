/** One pass of every background job, for hosts that sleep: run this on a schedule. */
import { loadConfig } from "./config.js";
import { openDb, prepareDb } from "./db.js";
import { makeJobs } from "./jobs.js";

const config = loadConfig();
const db = openDb(config.databaseUrl);
await prepareDb(db, config.deployment);
const jobs = makeJobs(config, db, {
  info: (data, message) => console.log(message, JSON.stringify(data)),
  error: (data, message) => console.error(message, JSON.stringify(data)),
});

await jobs.index();
await jobs.extend();
while ((await jobs.keep()) > 0) await jobs.index();
await jobs.index();
while ((await jobs.deliver()) > 0);
await db.end();
