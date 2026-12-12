import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { onTestFinished } from "vitest";

export interface BuildOptions {
  readonly entry: string;
  readonly usePlugin: boolean;
}

export interface BuildResult {
  readonly code: string;
  readonly map?: string;
  readonly exports: Record<string, unknown>;
  readonly warnings: readonly string[];
  readonly bundledModules: readonly string[];
}

export interface BundlerAdapter {
  readonly name: string;
  build(options: BuildOptions): Promise<BuildResult>;
}

const requireFromHere = createRequire(import.meta.url);

export async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  onTestFinished(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

export async function loadModuleExports(filePath: string): Promise<Record<string, unknown>> {
  if (filePath.endsWith(".cjs")) {
    const loaded = requireFromHere(filePath) as Record<string, unknown>;
    return { ...loaded };
  }
  const loaded = (await import(pathToFileURL(filePath).href)) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(loaded));
}
