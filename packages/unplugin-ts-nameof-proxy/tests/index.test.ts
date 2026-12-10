import { expect, test } from "vitest";

import { transform } from "../src/core";
import { codeToOptimize, codeToPreserve } from "./fixtures";

test("optimizes all static selector calls for every API", () => {
  const result = transform(codeToOptimize);

  expect(result).not.toBeNull();
  expect(result!.map.version).toBe(3);

  const output = result!.code;
  expect(output).toContain('"length"');
  expect(output).toContain('["toString","length"]');
  expect(output).toContain('["name","length","toString"]');
  expect(output).toContain('[["name","length","toString"]]');
  expect(output).toContain('[["name","length","toString"],["name","length"]]');
  expect(output).toContain(`"['name']['length']['toString']"`);
  expect(output).toContain(`["['name']['length']['toString']","['name']['length']"]`);
  expect(output).not.toMatch(/\b(nameOf|namesOf|pathOf|pathsOf|pathStringOf|pathStringsOf)\s*\(/);
});

test("returns null when no calls can be folded", () => {
  expect(transform(codeToPreserve)).toBeNull();
});
