import { describe, expect, test } from "vitest";
import { pathsOf } from "../src";
import { student } from "./fixtures";

function expectNativeError(fn: () => unknown, message: string): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  expect(Object.getPrototypeOf(caught)).toBe(Error.prototype);
  expect((caught as Error).message).toBe(message);
}

describe("pathsOf", () => {
  test("Do not use type parameter", () => {
    const paths = pathsOf(student, (s) => (s.age, s.name.length));
    expect(paths).toStrictEqual([["age"], ["name", "length"]]);
  });

  test("Use type parameter", () => {
    const paths = pathsOf<typeof student>((s) => (s.age, s.name.length));
    expect(paths).toStrictEqual([["age"], ["name", "length"]]);
  });

  test("Get the path of the function", () => {
    const paths = pathsOf(
      () => {},
      (fn) => fn.call,
    );
    expect(paths).toStrictEqual([["call"]]);
  });

  test("returns [] for empty and identity selectors", () => {
    expect(pathsOf(student, () => {})).toStrictEqual([]);
    expect(pathsOf<typeof student>(() => {})).toStrictEqual([]);
    expect(pathsOf(student, (s) => s)).toStrictEqual([]);
    expect(pathsOf<typeof student>((s) => s)).toStrictEqual([]);
  });

  test("preserves deep, duplicate, block-body, and special string keys", () => {
    type RecordNode = { [key: string]: RecordNode };
    const protoKey = "__proto__";

    expect(
      pathsOf<RecordNode>((s) => {
        void s[""]["-0"][protoKey].constructor.toString.hasOwnProperty;
        void s["a.b"]["a[0]"]["a'b"]["c\\"]["e\nf"]["\uD800"];
        void s.dup;
        void s.dup;
      }),
    ).toStrictEqual([
      ["", "-0", "__proto__", "constructor", "toString", "hasOwnProperty"],
      ["a.b", "a[0]", "a'b", "c\\", "e\nf", "\uD800"],
      ["dup"],
      ["dup"],
    ]);
  });

  test("handles non-plain targets without dereferencing or invoking them", () => {
    const unreadTarget = () => {
      throw new Error("target must not be called");
    };
    const nullProto = Object.create(null) as { key: string };

    expect(pathsOf(null as unknown as typeof student, (s) => s.age)).toStrictEqual([["age"]]);
    expect(pathsOf(undefined as unknown as typeof student, (s) => s.name)).toStrictEqual([
      ["name"],
    ]);
    expect(pathsOf(42, (n) => n.toFixed)).toStrictEqual([["toFixed"]]);
    expect(pathsOf("text", (str) => str.length)).toStrictEqual([["length"]]);
    expect(pathsOf(true, (b) => b.valueOf)).toStrictEqual([["valueOf"]]);
    expect(pathsOf(1n, (b) => b.toString)).toStrictEqual([["toString"]]);
    expect(pathsOf(Symbol("target"), (sym) => sym.description)).toStrictEqual([["description"]]);
    expect(pathsOf([1, 2], (arr) => arr[0])).toStrictEqual([["0"]]);
    expect(pathsOf(nullProto, (obj) => obj.key)).toStrictEqual([["key"]]);
    expect(pathsOf(unreadTarget, (fn) => fn.name)).toStrictEqual([["name"]]);
  });

  test("throws native Error for symbol keys at root or nested depth", () => {
    const unnamed = Symbol();
    const named = Symbol("secret");
    const globalSym = Symbol.for("shared");
    type AnyRecord = Record<PropertyKey, Record<PropertyKey, unknown>>;

    expectNativeError(
      () => pathsOf<AnyRecord>((s) => s[named]),
      "ts-nameof-proxy: The path cannot contain Symbol(secret).",
    );
    expectNativeError(
      () => pathsOf({}, (s: AnyRecord) => s.a[globalSym]),
      "ts-nameof-proxy: The path cannot contain Symbol(shared).",
    );
    expectNativeError(
      () => pathsOf<AnyRecord>((s) => s.a.b[Symbol.iterator]),
      "ts-nameof-proxy: The path cannot contain Symbol(Symbol.iterator).",
    );
    expectNativeError(
      () => pathsOf<AnyRecord>((s) => s[unnamed]),
      "ts-nameof-proxy: The path cannot contain Symbol().",
    );
  });

  test("isolates re-entrant calls, error recovery, and returned array mutations", () => {
    type AnyNode = { [key: PropertyKey]: AnyNode };
    let innerResult: string[][] = [];

    const outerResult = pathsOf<AnyNode>((outer) => {
      void outer.first.leaf;
      innerResult = pathsOf<AnyNode>((inner) => {
        void inner.nested.value;
      });
      void outer.second;
    });

    expect(innerResult).toStrictEqual([["nested", "value"]]);
    expect(outerResult).toStrictEqual([["first", "leaf"], ["second"]]);

    outerResult[0].push("mutated");
    outerResult.push(["extra"]);
    expect(pathsOf(student, (s) => s.age)).toStrictEqual([["age"]]);

    const recoveredOuter = pathsOf<AnyNode>((outer) => {
      void outer.before;
      expectNativeError(
        () => pathsOf<AnyNode>((inner) => inner.bad[Symbol("inner")]),
        "ts-nameof-proxy: The path cannot contain Symbol(inner).",
      );
      void outer.after;
    });

    expect(recoveredOuter).toStrictEqual([["before"], ["after"]]);
    expect(pathsOf(student, (s) => s.name)).toStrictEqual([["name"]]);
  });
});
