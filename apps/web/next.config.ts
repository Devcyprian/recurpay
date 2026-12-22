import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import type { NextConfig } from "next";

const root = join(import.meta.dirname, "../..");
// Read only what the web app needs from the shared .env, never the keys in it.
const file = join(root, ".env");
const shared = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
const setting = (name: string, fallback: string) => process.env[name] ?? shared[name] ?? fallback;

const network = setting("RECURPAY_NETWORK", "testnet");
const deploymentFile = join(root, `deployments/${network}.json`);
if (!existsSync(deploymentFile)) {
  throw new Error(`deployments/${network}.json is missing. Run scripts/deploy.sh ${network}`);
}

const config: NextConfig = {
  turbopack: { root },
  poweredByHeader: false,
  env: { NEXT_PUBLIC_DEPLOYMENT: JSON.stringify(JSON.parse(readFileSync(deploymentFile, "utf8"))) },
  rewrites: async () => [
    { source: "/api/:path*", destination: `${setting("API_URL", "http://localhost:4000").replace(/\/$/, "")}/:path*` },
  ],
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        // Checkout asks for a signature, so no other site may put it in a frame.
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
  ],
};
export default config;
