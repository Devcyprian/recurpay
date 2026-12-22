import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [{ ignores: [".next/", "next-env.d.ts", "public/"] }, ...nextVitals, ...nextTypescript];
export default config;
