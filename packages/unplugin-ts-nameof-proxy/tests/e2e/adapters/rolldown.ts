import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { rolldown } from "rolldown";
import { unplugin } from "unplugin-ts-nameof-proxy";

import { type BundlerAdapter, createTempDir, loadModuleExports } from "../harness";

export const rolldownAdapter: BundlerAdapter = {
  name: "rolldown",
  async build(options) {
    const outDir = await createTempDir("unplugin-ts-nameof-rolldown-");
    const warnings: string[] = [];

    const bundle = await rolldown({
      input: options.entry,
      plugins: options.usePlugin ? [unplugin.rolldown()] : [],
      onwarn(warning) {
        warnings.push(warning.message);
      },
    });

    try {
      const output = await bundle.write({
        dir: outDir,
        format: "esm",
        sourcemap: true,
        entryFileNames: "bundle.mjs",
      });

      const bundledModules = output.output.flatMap((item) => {
        return item.type === "chunk" ? Object.keys(item.modules) : [];
      });

      const bundlePath = join(outDir, "bundle.mjs");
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
    } finally {
      await bundle.close();
    }
  },
};
