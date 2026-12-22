import { defineConfig } from "vitest/config";

// The suites share one database, so files run one after another.
export default defineConfig({ test: { fileParallelism: false, env: { NODE_ENV: "test" } } });
