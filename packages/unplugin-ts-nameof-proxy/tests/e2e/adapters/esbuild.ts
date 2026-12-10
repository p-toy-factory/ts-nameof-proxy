import { readFile } from "node:fs/promises";
import { join } from "node:path";

import esbuild from "esbuild";
import { unplugin } from "unplugin-ts-nameof-proxy";

import { type BundlerAdapter, createTempDir, loadModuleExports } from "../harness";

export const esbuildAdapter: BundlerAdapter = {
  name: "esbuild",
  async build(options) {
    const outDir = await createTempDir("unplugin-ts-nameof-esbuild-");
    const bundlePath = join(outDir, "bundle.mjs");

    const result = await esbuild.build({
      entryPoints: [options.entry],
      bundle: true,
      format: "esm",
      platform: "node",
      sourcemap: true,
      metafile: true,
      write: true,
      outfile: bundlePath,
      plugins: options.usePlugin ? [unplugin.esbuild()] : [],
    });

    const warnings = result.warnings.map((warning) => {
      return warning.text;
    });
    const bundledModules = Object.keys(result.metafile.inputs);
    const code = await readFile(bundlePath, "utf8");
    const map = await readFile(join(outDir, "bundle.mjs.map"), "utf8");
    const exports = await loadModuleExports(bundlePath);

    return {
      code,
      map,
      exports,
      warnings,
      bundledModules,
    };
  },
};
