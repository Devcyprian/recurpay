import { defineConfig } from "tsup";

export default defineConfig([
  { entry: { index: "src/index.ts" }, format: "esm", dts: true, clean: true, target: "es2022" },
  { entry: { button: "src/button.ts" }, format: "iife", minify: true, target: "es2022" },
]);
