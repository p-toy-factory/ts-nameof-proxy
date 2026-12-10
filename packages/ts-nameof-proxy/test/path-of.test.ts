import { describe, expect, test } from "vitest";
import { pathOf } from "../src";
import { student } from "./fixtures";

describe("pathOf", () => {
  test("Do not use type parameter", () => {
    const separatedPathIncludesAge = pathOf(student, (s) => s.age);
    const separatedPathIncludesNameAndZero = pathOf(student, (s) => s.name[0]);

    expect(separatedPathIncludesAge).toEqual(["age"]);
    expect(separatedPathIncludesNameAndZero).toEqual(["name", "0"]);
  });

  test("Use type parameter", () => {
    const separatedPathIncludesAge = pathOf<typeof student>((s) => s.age);
    const separatedPathIncludesNameAndZero = pathOf<typeof student>((s) => s.name[0]);

    expect(separatedPathIncludesAge).toEqual(["age"]);
    expect(separatedPathIncludesNameAndZero).toEqual(["name", "0"]);
  });

  test("Get the separated path of the function", () => {
    const separatedPathIncludesCall = pathOf(
      () => {},
      (fn) => fn.call,
    );
    expect(separatedPathIncludesCall).toStrictEqual(["call"]);
  });

  test("returns [] for empty and identity selectors and selects first chain", () => {
    type Dict = { [key: PropertyKey]: Dict };
    expect(pathOf(student, () => {})).toStrictEqual([]);
    expect(pathOf<typeof student>(() => {})).toStrictEqual([]);
    expect(pathOf(student, (s) => s)).toStrictEqual([]);
    expect(pathOf<typeof student>((s) => s)).toStrictEqual([]);
    expect(pathOf(student, (s) => (s.name[0], s.age))).toStrictEqual(["name", "0"]);
    const protoKey = "__proto__";
    expect(pathOf<Dict>((d) => d["-0"][protoKey][""])).toStrictEqual(["-0", "__proto__", ""]);
    expect(() => pathOf<Dict>((d) => d.a[Symbol("s")])).toThrow(
      "ts-nameof-proxy: The path cannot contain Symbol(s).",
    );
  });
});
