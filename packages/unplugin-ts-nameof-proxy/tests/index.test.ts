import { expect, test } from "vitest";

import { transform } from "../src/core";
import { codeToPreserve } from "./fixtures";

test("returns null when no calls can be folded", () => {
  expect(transform(codeToPreserve)).toBeNull();
});

test.each([
  "bun",
  "esbuild",
  "farm",
  "rolldown",
  "rollup",
  "rsbuild",
  "rspack",
  "unloader",
  "vite",
  "webpack",
])("exports %s subpath plugin factory", async (bundler) => {
  const mod = await import(`unplugin-ts-nameof-proxy/${bundler}`);
  expect(typeof mod.default).toBe("function");
});
