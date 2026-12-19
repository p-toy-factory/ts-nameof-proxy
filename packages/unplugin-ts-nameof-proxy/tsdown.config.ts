import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/bun.ts",
    "src/esbuild.ts",
    "src/farm.ts",
    "src/rolldown.ts",
    "src/rollup.ts",
    "src/rsbuild.ts",
    "src/rspack.ts",
    "src/unloader.ts",
    "src/vite.ts",
    "src/webpack.ts",
  ],
  format: "esm",
  dts: true,
  deps: {
    dts: {
      neverBundle: true,
    },
  },
  outExtensions: ({ format }) => (format === "es" ? { dts: ".d.ts", js: ".mjs" } : undefined),
  exports: {
    legacy: true,
    customExports: {
      ".": {
        types: "./dist/index.d.ts",
        import: "./dist/index.mjs",
      },
      "./bun": {
        types: "./dist/bun.d.ts",
        import: "./dist/bun.mjs",
      },
      "./esbuild": {
        types: "./dist/esbuild.d.ts",
        import: "./dist/esbuild.mjs",
      },
      "./farm": {
        types: "./dist/farm.d.ts",
        import: "./dist/farm.mjs",
      },
      "./rolldown": {
        types: "./dist/rolldown.d.ts",
        import: "./dist/rolldown.mjs",
      },
      "./rollup": {
        types: "./dist/rollup.d.ts",
        import: "./dist/rollup.mjs",
      },
      "./rsbuild": {
        types: "./dist/rsbuild.d.ts",
        import: "./dist/rsbuild.mjs",
      },
      "./rspack": {
        types: "./dist/rspack.d.ts",
        import: "./dist/rspack.mjs",
      },
      "./unloader": {
        types: "./dist/unloader.d.ts",
        import: "./dist/unloader.mjs",
      },
      "./vite": {
        types: "./dist/vite.d.ts",
        import: "./dist/vite.mjs",
      },
      "./webpack": {
        types: "./dist/webpack.d.ts",
        import: "./dist/webpack.mjs",
      },
      "./package.json": "./package.json",
    },
  },
});
