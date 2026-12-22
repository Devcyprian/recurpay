import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const system = "/opt/pw-browsers/chromium";

export default defineConfig({
  testDir: "e2e",
  // The tests share one chain and one clock, so they run in order.
  workers: 1,
  fullyParallel: false,
  timeout: 180_000,
  expect: { timeout: 45_000 },
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
    launchOptions: existsSync(system) ? { executablePath: system } : {},
  },
  webServer: [
    { command: "node apps/api/dist/main.js", env: { PORT: "4000" }, url: "http://localhost:4000/ready", timeout: 60_000 },
    { command: "pnpm --filter @recurpay/web start", env: { PORT: "3000" }, url: "http://localhost:3000", timeout: 60_000 },
  ],
});
