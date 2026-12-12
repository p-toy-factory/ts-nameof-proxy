import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { type EncodedSourceMap, originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import { describe, expect, test } from "vitest";

import { esbuildAdapter } from "./adapters/esbuild";
import { rolldownAdapter } from "./adapters/rolldown";
import { rspackAdapter } from "./adapters/rspack";
import { viteAdapter } from "./adapters/vite";
import type { BundlerAdapter } from "./harness";

const fixturesDir = fileURLToPath(new URL("./fixtures", import.meta.url));
const adapters: readonly BundlerAdapter[] = [
  rspackAdapter,
  viteAdapter,
  rolldownAdapter,
  esbuildAdapter,
];

function hasRuntimeProxyModule(modules: readonly string[]): boolean {
  return modules.some((moduleId) => {
    return (
      moduleId.includes("ts-nameof-proxy/dist") ||
      moduleId.includes("ts-nameof-proxy/src") ||
      moduleId.endsWith("/ts-nameof-proxy/index.mjs")
    );
  });
}

function findTokenPosition(
  code: string,
  token: string,
): { readonly line: number; readonly column: number } {
  const index = code.indexOf(token);
  if (index === -1) {
    throw new Error(`Could not locate token ${token} in emitted bundle.`);
  }
  const before = code.slice(0, index);
  const lines = before.split("\n");
  return {
    line: lines.length,
    column: lines[lines.length - 1]!.length,
  };
}

describe.each(adapters)("$name E2E", (adapter) => {
  test("folds all static APIs and tree-shakes the runtime proxy", async () => {
    const result = await adapter.build({
      entry: resolve(fixturesDir, "aot-only/entry.ts"),
      usePlugin: true,
    });

    expect(result.warnings).toStrictEqual([]);
    expect(hasRuntimeProxyModule(result.bundledModules)).toBe(false);
    expect(result.code).not.toContain("RUNTIME_VALUE_MUST_NOT_BE_EVALUATED");
    expect(result.exports.results).toStrictEqual({
      singleArg: "name",
      twoArgUnused: "full-name",
      fnAsFirstArg: "id",
      computedIndex: "0",
      unicodeAndQuoteKeys: ["中文键", "it's"],
      singleInPluralNames: ["name"],
      sequenceInSingularName: "name",
      pathSingle: ["profile", "tags", "0"],
      pathsSingleExpr: [["profile", "name"]],
      pathsSequence: [["profile", "name"], ["id"]],
      pathStringSingle: "['profile']['full-name']",
      pathStringsMultiple: ["['profile']['name']", "['id']"],
      strictPathString: "['profile']['it\\'s']",
      strictPathStrings: ["['profile']['a\\\\b']", "['profile']['e\\nf\\r']"],
      nsDefaultName: "name",
      nsStrictPathString: "['profile']['it\\'s']",
      cjsResults: {
        destructuredName: "name",
        destructuredDefaultPathString: "['profile']['it's']",
        namespaceStrictPathString: "['profile']['it\\'s']",
        directStrictPathStrings: ["['profile']['a\\'][\\'b']", "['profile']['line\\nbreak']"],
      },
      extensionAliasMarker: "extension-alias:version",
    });
  });

  test("matches runtime ts-nameof-proxy behavior via differential oracle", async () => {
    const entry = resolve(fixturesDir, "differential/entry.ts");
    const withPlugin = await adapter.build({ entry, usePlugin: true });
    const withoutPlugin = await adapter.build({ entry, usePlugin: false });

    expect(withPlugin.warnings).toStrictEqual([]);
    expect(withPlugin.exports.parity).toStrictEqual(withoutPlugin.exports.parity);
  });

  test("preserves dynamic calls and keeps real runtime fallback working", async () => {
    const result = await adapter.build({
      entry: resolve(fixturesDir, "mixed-fallback/entry.ts"),
      usePlugin: true,
    });

    expect(result.warnings).toStrictEqual([]);
    expect(hasRuntimeProxyModule(result.bundledModules)).toBe(true);
    expect(result.exports.mixedResults).toStrictEqual({
      folded: "id",
      dynamicIndex: ["nested", "0", "title"],
      blockBodyArrow: ["id"],
      variableSelector: "id",
      shadowed: "shadowed-result",
      outerRef: [],
      emptyErrorMessage: "ts-nameof-proxy: No properties were read.",
      symbolErrorMessage: "ts-nameof-proxy: The path cannot contain Symbol(hidden).",
      strictFolded: "['it\\'s']",
      strictDynamic: ["['nested']['0']['a\\'b']"],
    });
  });

  test("handles TSX, MTS, untouched passthrough modules, and valid sourcemaps", async () => {
    const result = await adapter.build({
      entry: resolve(fixturesDir, "tsx-multifile/entry.tsx"),
      usePlugin: true,
    });

    expect(result.warnings).toStrictEqual([]);
    expect(result.exports.tsxResult).toStrictEqual({
      view: { tag: "div", field: "name" },
      transformedToken: "SOURCEMAP_TRANSFORMED_MARKER",
      helperPath: ["route", "segment"],
      untouched: {
        label: "UNTOUCHED_MODULE",
        lineToken: "SOURCEMAP_UNTOUCHED_MARKER",
      },
    });

    expect(result.map).toBeDefined();
    const rawMap = JSON.parse(result.map!) as EncodedSourceMap;
    expect(rawMap.version).toBe(3);

    const traceMap = new TraceMap(rawMap);
    const untouchedPos = findTokenPosition(result.code, "SOURCEMAP_UNTOUCHED_MARKER");
    const untouchedOriginal = originalPositionFor(traceMap, untouchedPos);
    expect(untouchedOriginal.source).toMatch(/untouched\.ts$/);
    expect(untouchedOriginal.line).toBe(5);

    const transformedPos = findTokenPosition(result.code, "SOURCEMAP_TRANSFORMED_MARKER");
    const transformedOriginal = originalPositionFor(traceMap, transformedPos);
    expect(transformedOriginal.source).toMatch(/entry\.tsx$/);
    expect(transformedOriginal.line).toBe(23);
  });
});
