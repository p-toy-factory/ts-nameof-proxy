import { expect, test } from "vitest";

import { transform } from "../src/core";
import { codeToOptimize, codeToPreserve } from "./fixtures";

test("optimizes all static selector calls for every API", () => {
  const output = transform(codeToOptimize);

  expect(output).toContain('"length"');
  expect(output).toContain('["toString", "length"]');
  expect(output).toContain('["name", "length", "toString"]');
  expect(output).toContain('[["name", "length", "toString"]]');
  expect(output).toContain('[["name", "length", "toString"], ["name", "length"]]');
  expect(output).toContain(`"['name']['length']['toString']"`);
  expect(output).toContain(`["['name']['length']['toString']", "['name']['length']"]`);
  expect(output).not.toMatch(/\b(nameOf|namesOf|pathOf|pathsOf|pathStringOf|pathStringsOf)\s*\(/);
});

test("preserves non-analyzable calls without folding", () => {
  const output = transform(codeToPreserve);

  expect(output.match(/\bnameOf\(/g)).toHaveLength(2);
  expect(output.match(/\bpathsOf\(/g)).toHaveLength(4);
  expect(output).toContain("String(pathsOf)");
  expect(output).toContain("globalThis.fetch");
});
