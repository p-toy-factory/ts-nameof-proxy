import { describe, expect, test } from "vitest";
import { pathStringsOf } from "../src";
import { student } from "./fixtures";

describe("pathStringsOf", () => {
  test("Do not use type parameter", () => {
    const paths = pathStringsOf(student, (s) => (s.age, s.name.length[0]));
    expect(paths).toStrictEqual(["['age']", "['name']['length']['0']"]);
  });

  test("Use type parameter", () => {
    const paths = pathStringsOf<typeof student>((s) => (s.age, s.name.length[0]));
    expect(paths).toStrictEqual(["['age']", "['name']['length']['0']"]);
  });

  test("Get the path of the function", () => {
    const paths = pathStringsOf(
      () => {},
      (fn) => fn.call,
    );
    expect(paths).toStrictEqual(["['call']"]);
  });

  test("Do nothing", () => {
    expect(pathStringsOf(student, () => {})).toStrictEqual([]);
    expect(pathStringsOf<typeof student>(() => {})).toStrictEqual([]);
    expect(pathStringsOf(student, (s) => s)).toStrictEqual([]);
    expect(pathStringsOf<typeof student>((s) => s)).toStrictEqual([]);
  });

  test("formats chains verbatim and rejects symbols", () => {
    type Dict = Record<PropertyKey, Record<PropertyKey, string>>;
    expect(
      pathStringsOf<Dict>((r) => (r["a'b"]["c\\"], r["e\nf\r"][""], r["e\nf\r"][""])),
    ).toStrictEqual(["['a'b']['c\\']", "['e\nf\r']['']", "['e\nf\r']['']"]);
    expect(() => pathStringsOf<Dict>((r) => r.a[Symbol("x")])).toThrow(
      "ts-nameof-proxy: The path cannot contain Symbol(x).",
    );
  });
});
