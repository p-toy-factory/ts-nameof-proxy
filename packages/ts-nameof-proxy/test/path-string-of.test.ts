import { describe, expect, test } from "vitest";
import { pathStringOf } from "../src";
import { student } from "./fixtures";

describe("pathStringOf", () => {
  test("Do not use type parameter", () => {
    const path = pathStringOf(student, (s) => s.name[0]);
    expect(path).toBe("['name']['0']");
  });

  test("Use type parameter", () => {
    const path = pathStringOf<typeof student>((s) => s.name[0]);
    expect(path).toBe("['name']['0']");
  });

  test("Get the path of the function", () => {
    const path = pathStringOf(
      () => {},
      (fn) => fn.call,
    );
    expect(path).toBe("['call']");
  });

  test("picks first chain and concatenates keys verbatim without escaping", () => {
    type Dict = Record<PropertyKey, Record<PropertyKey, Record<PropertyKey, string>>>;
    expect(pathStringOf(student, (s) => (s.name[0], s.age))).toBe("['name']['0']");
    expect(pathStringOf<Dict>((r) => r["a'b"]["c\\"]["e\nf\r"])).toBe("['a'b']['c\\']['e\nf\r']");
    const protoKey = "__proto__";
    expect(pathStringOf<Dict>((r) => r[""][protoKey]["a[0]"])).toBe("['']['__proto__']['a[0]']");
  });

  test("throws native Error when no properties are read and rejects symbols", () => {
    expect(() => pathStringOf(student, () => {})).toThrow(
      "ts-nameof-proxy: No properties were read.",
    );
    expect(() => pathStringOf<typeof student>(() => {})).toThrow(
      "ts-nameof-proxy: No properties were read.",
    );
    expect(() => pathStringOf(student, (s) => s)).toThrow(
      "ts-nameof-proxy: No properties were read.",
    );
    expect(() => pathStringOf<typeof student>((s) => s)).toThrow(
      "ts-nameof-proxy: No properties were read.",
    );
    expect(() => pathStringOf<Record<PropertyKey, unknown>>((s) => s[Symbol.iterator])).toThrow(
      "ts-nameof-proxy: The path cannot contain Symbol(Symbol.iterator).",
    );
  });
});
