import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/strict.ts"],
  format: "esm",
  dts: true,
  outExtensions: ({ format }) => (format === "es" ? { dts: ".d.ts", js: ".mjs" } : undefined),
  exports: {
    legacy: true,
    customExports: {
      ".": {
        types: "./dist/index.d.ts",
        import: "./dist/index.mjs",
      },
      "./strict": {
        types: "./dist/strict.d.ts",
        import: "./dist/strict.mjs",
      },
      "./package.json": "./package.json",
    },
  },
});
