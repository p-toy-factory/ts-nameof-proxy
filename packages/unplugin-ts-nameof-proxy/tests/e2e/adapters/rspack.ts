import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { type Configuration, rspack, type Stats } from "@rspack/core";
import { unplugin } from "unplugin-ts-nameof-proxy";

import { type BundlerAdapter, createTempDir, loadModuleExports } from "../harness";

function compile(config: Configuration): Promise<Stats> {
  return new Promise((resolve, reject) => {
    const compiler = rspack(config);

    compiler.run((error, stats) => {
      compiler.close((closeError) => {
        if (error) {
          reject(error);
          return;
        }
        if (closeError) {
          reject(closeError);
          return;
        }
        if (stats) {
          resolve(stats);
          return;
        }
        reject(new Error("Rspack did not return compilation stats."));
      });
    });
  });
}

function collectModuleIdentifiers(stats: Stats): string[] {
  return [...stats.compilation.modules]
    .map((mod) => {
      const withResource = mod as { resource?: string; identifier?: () => string };
      return withResource.resource ?? withResource.identifier?.() ?? "";
    })
    .filter((value) => {
      return value.length > 0;
    });
}

export const rspackAdapter: BundlerAdapter = {
  name: "rspack",
  async build(options) {
    const outDir = await createTempDir("unplugin-ts-nameof-rspack-");
    const stats = await compile({
      context: dirname(options.entry),
      mode: "production",
      target: "node",
      entry: options.entry,
      devtool: "source-map",
      output: {
        path: outDir,
        filename: "bundle.cjs",
        library: {
          type: "commonjs2",
        },
      },
      resolve: {
        extensions: [".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"],
        extensionAlias: {
          ".js": [".ts", ".js"],
          ".mjs": [".mts", ".mjs"],
        },
      },
      module: {
        rules: [
          {
            test: /\.[cm]?[jt]sx?$/i,
            exclude: /node_modules/,
            sideEffects: false,
            use: {
              loader: "builtin:swc-loader",
              options: {
                detectSyntax: "auto",
                jsc: {
                  target: "es2022",
                },
              },
            },
          },
        ],
      },
      plugins: options.usePlugin ? [unplugin.rspack()] : [],
      optimization: {
        minimize: true,
        sideEffects: true,
        usedExports: true,
      },
    });

    if (stats.hasErrors()) {
      throw new Error(stats.toString({ all: false, errors: true, errorDetails: true }));
    }

    const details = stats.toJson({
      all: false,
      warnings: true,
    });
    const warnings = (details.warnings ?? []).map((warning) => {
      return warning.message;
    });
    const bundledModules = collectModuleIdentifiers(stats);

    const bundlePath = join(outDir, "bundle.cjs");
    const code = await readFile(bundlePath, "utf8");
    const map = await readFile(join(outDir, "bundle.cjs.map"), "utf8");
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
