import { describe, expect, test } from "vitest";
import { namesOf } from "../src/names-of";
import { student } from "./fixtures";

describe("namesOf", () => {
  test("Do not use type parameter", () => {
    const paths = namesOf(student, (s) => (s.age, s.name.length));
    expect(paths).toStrictEqual(["age", "length"]);
  });

  test("Use type parameter", () => {
    const paths = namesOf<typeof student>((s) => (s.age, s.name.length));
    expect(paths).toStrictEqual(["age", "length"]);
  });

  test("Get the path of the function", () => {
    const paths = namesOf(
      () => {},
      (fn) => fn.call,
    );
    expect(paths).toStrictEqual(["call"]);
  });

  test("Do nothing", () => {
    expect(namesOf(student, () => {})).toStrictEqual([]);
    expect(namesOf<typeof student>(() => {})).toStrictEqual([]);
    expect(namesOf(student, (s) => s)).toStrictEqual([]);
    expect(namesOf<typeof student>((s) => s)).toStrictEqual([]);
  });

  test("preserves duplicates and special keys and rejects symbols", () => {
    type Dict = { [key: PropertyKey]: Dict };
    const protoKey = "__proto__";
    expect(namesOf<Dict>((d) => (d[""][protoKey], d[""][protoKey]))).toStrictEqual([
      "__proto__",
      "__proto__",
    ]);
    expect(() => namesOf<Dict>((d) => d[Symbol.for("sym")])).toThrow(
      "ts-nameof-proxy: The path cannot contain Symbol(sym).",
    );
  });
});
