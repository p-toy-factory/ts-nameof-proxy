import { describe, expect, test } from "vitest";
import * as defaultEntry from "../src";
import * as strictEntry from "../src/strict";
import { student } from "./fixtures";

describe("ts-nameof-proxy/strict", () => {
  test("mirrors all default exports and shares base functions", () => {
    expect(strictEntry.nameOf).toBe(defaultEntry.nameOf);
    expect(strictEntry.namesOf).toBe(defaultEntry.namesOf);
    expect(strictEntry.pathOf).toBe(defaultEntry.pathOf);
    expect(strictEntry.pathsOf).toBe(defaultEntry.pathsOf);
    expect(typeof strictEntry.pathStringOf).toBe("function");
    expect(typeof strictEntry.pathStringsOf).toBe("function");
  });

  test("escapes quotes, backslashes, and line breaks unlike default entry", () => {
    type Dict = { [key: string]: Dict };

    expect(strictEntry.pathStringOf<Dict>((r) => r["a'b"]["c\\"]["e\nf\r"])).toBe(
      "['a\\'b']['c\\\\']['e\\nf\\r']",
    );
    expect(
      strictEntry.pathStringOf({} as Dict, (r) => r["'a'"]["\\\\"]["\\n"]["\n"]["a\\b'c\r\ntail"]),
    ).toBe("['\\'a\\'']['\\\\\\\\']['\\\\n']['\\n']['a\\\\b\\'c\\r\\ntail']");

    expect(
      strictEntry.pathStringsOf({} as Dict, (r) => (r["a']['b"].c, r.a["b']['c"], r.a.b)),
    ).toStrictEqual(["['a\\'][\\'b']['c']", "['a']['b\\'][\\'c']", "['a']['b']"]);

    expect(defaultEntry.pathStringOf({} as Dict, (r) => r["a'b"])).toBe("['a'b']");
  });

  test("matches default behavior for standard, empty, multi-chain, and error selectors", () => {
    expect(strictEntry.pathStringOf(student, (s) => s.name[0])).toBe("['name']['0']");
    expect(strictEntry.pathStringOf<typeof student>((s) => (s.name[0], s.age))).toBe(
      "['name']['0']",
    );
    expect(strictEntry.pathStringOf(null as unknown as typeof student, (s) => s.age)).toBe(
      "['age']",
    );
    expect(
      strictEntry.pathStringsOf<typeof student>((s) => (s.age, s.name.length[0])),
    ).toStrictEqual(["['age']", "['name']['length']['0']"]);

    expect(strictEntry.pathStringsOf(student, () => {})).toStrictEqual([]);
    expect(strictEntry.pathStringsOf<typeof student>((s) => s)).toStrictEqual([]);
    expect(() => strictEntry.pathStringOf(student, () => {})).toThrow(
      "ts-nameof-proxy: No properties were read.",
    );
    expect(() => strictEntry.pathStringOf<typeof student>((s) => s)).toThrow(
      "ts-nameof-proxy: No properties were read.",
    );
    expect(() =>
      strictEntry.pathStringOf<Record<PropertyKey, unknown>>((s) => s[Symbol("strict")]),
    ).toThrow("ts-nameof-proxy: The path cannot contain Symbol(strict).");
  });
});
