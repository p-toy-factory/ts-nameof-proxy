import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { unplugin } from "unplugin-ts-nameof-proxy";
import { build } from "vite";

import { type BundlerAdapter, createTempDir, loadModuleExports } from "../harness";

interface OutputChunkLike {
  readonly type: string;
  readonly fileName: string;
  readonly modules?: Record<string, unknown>;
}

interface BuildOutputLike {
  readonly output: readonly OutputChunkLike[];
}

export const viteAdapter: BundlerAdapter = {
  name: "vite",
  async build(options) {
    const outDir = await createTempDir("unplugin-ts-nameof-vite-");
    const warnings: string[] = [];

    const rawOutput = await build({
      configFile: false,
      root: dirname(options.entry),
      logLevel: "silent",
      plugins: options.usePlugin ? [unplugin.vite()] : [],
      build: {
        outDir,
        emptyOutDir: true,
        write: true,
        sourcemap: true,
        minify: false,
        lib: {
          entry: options.entry,
          formats: ["es"],
          fileName: () => {
            return "bundle";
          },
        },
        rolldownOptions: {
          onwarn(warning) {
            warnings.push(warning.message);
          },
        },
      },
    });

    const outputContainer = Array.isArray(rawOutput) ? rawOutput[0] : rawOutput;
    const outputItems = (outputContainer as BuildOutputLike).output;
    const chunks = outputItems.filter((item) => {
      return item.type === "chunk";
    });
    const [entryChunk] = chunks;
    if (!entryChunk) {
      throw new Error("Vite did not emit an entry chunk.");
    }

    const bundledModules = chunks.flatMap((chunk) => {
      return Object.keys(chunk.modules ?? {});
    });

    const bundlePath = join(outDir, entryChunk.fileName);
    const code = await readFile(bundlePath, "utf8");
    const map = await readFile(`${bundlePath}.map`, "utf8");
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
