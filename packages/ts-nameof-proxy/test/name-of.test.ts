import { describe, expect, test } from "vitest";
import { nameOf } from "../src";
import { student } from "./fixtures";

describe("nameOf", () => {
  test("Do not use type parameter", () => {
    const age = nameOf(student, (s) => s.age);
    const length = nameOf(student, (s) => s.name.length);

    expect(age).toBe("age");
    expect(length).toBe("length");
  });

  test("Use type parameter", () => {
    const age = nameOf<typeof student>((s) => s.age);
    const length = nameOf<typeof student>((s) => s.name.length);

    expect(age).toBe("age");
    expect(length).toBe("length");
  });

  test("Get the property name of the function", () => {
    const name = nameOf(
      () => {},
      (fn) => fn.call,
    );
    expect(name).toBe("call");
  });

  test("picks the last segment of the first chain and preserves special keys", () => {
    type Dict = { [key: string]: Dict };
    const protoKey = "__proto__";
    expect(nameOf(student, (s) => (s.age, s.name.length))).toBe("age");
    expect(nameOf<typeof student>((s) => (s.name.length, s.age))).toBe("length");
    expect(nameOf<Dict>((d) => d[protoKey][""]["a.b"])).toBe("a.b");
  });

  test("throws native Error when no properties are read", () => {
    const checkEmpty = (fn: () => unknown): void => {
      let caught: unknown;
      try {
        fn();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(Object.getPrototypeOf(caught)).toBe(Error.prototype);
      expect((caught as Error).message).toBe("ts-nameof-proxy: No properties were read.");
    };

    checkEmpty(() => nameOf(student, () => {}));
    checkEmpty(() => nameOf<typeof student>(() => {}));
    checkEmpty(() => nameOf(student, (s) => s));
    checkEmpty(() => nameOf<typeof student>((s) => s));
  });

  test("propagates symbol key rejection", () => {
    type SymObj = Record<PropertyKey, unknown>;
    expect(() => nameOf<SymObj>((s) => s[Symbol("k")])).toThrow(
      "ts-nameof-proxy: The path cannot contain Symbol(k).",
    );
  });
});
