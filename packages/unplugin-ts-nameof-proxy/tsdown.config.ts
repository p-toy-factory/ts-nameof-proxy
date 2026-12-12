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
	outExtensions: ({ format }) =>
		format === "es" ? { dts: ".d.ts", js: ".mjs" } : undefined,
	exports: {
		legacy: true,
		customExports: {
			"./package.json": "./package.json",
		},
	},
});
