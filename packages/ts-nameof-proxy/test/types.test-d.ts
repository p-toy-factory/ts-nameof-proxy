import { describe, expectTypeOf, test } from "vitest";
import type { NameSelector } from "../src";
import * as defaultEntry from "../src";
import type { NameSelector as StrictNameSelector } from "../src/strict";
import * as strictEntry from "../src/strict";

interface NestedModel {
  name: string;
  age: number;
  tags: readonly string[];
  nested: {
    count: number;
    optional?: {
      label: string;
    };
  };
}

type CallableWithProp = ((input: number) => string) & { tag: string };

function createSampleModel(): NestedModel {
  return {
    name: "alice",
    age: 20,
    tags: ["a", "b"],
    nested: {
      count: 1,
      optional: {
        label: "ok",
      },
    },
  };
}

function createCallableFixture(): CallableWithProp {
  const callable: CallableWithProp = Object.assign(
    (input: number): string => {
      return String(input);
    },
    { tag: "callable" },
  );
  return callable;
}

describe("ts-nameof-proxy entry & type export parity", () => {
  test("strict entry matches default entry module and selector types", () => {
    expectTypeOf<typeof strictEntry>().toEqualTypeOf<typeof defaultEntry>();
    expectTypeOf<StrictNameSelector<NestedModel>>().toEqualTypeOf<NameSelector<NestedModel>>();
    expectTypeOf(strictEntry.pathStringOf).toEqualTypeOf(defaultEntry.pathStringOf);
    expectTypeOf(strictEntry.pathStringsOf).toEqualTypeOf(defaultEntry.pathStringsOf);
  });
});

describe("ts-nameof-proxy return types across all exports", () => {
  test("infers exact return types for 1-arg and 2-arg overloads", () => {
    const model = createSampleModel();

    expectTypeOf(defaultEntry.nameOf<NestedModel>((s) => s.name)).toEqualTypeOf<string>();
    expectTypeOf(defaultEntry.nameOf(model, (s) => s.name)).toEqualTypeOf<string>();

    expectTypeOf(defaultEntry.namesOf<NestedModel>((s) => s.name)).toEqualTypeOf<string[]>();
    expectTypeOf(defaultEntry.namesOf(model, (s) => s.name)).toEqualTypeOf<string[]>();

    expectTypeOf(defaultEntry.pathOf<NestedModel>((s) => s.nested)).toEqualTypeOf<string[]>();
    expectTypeOf(defaultEntry.pathOf(model, (s) => s.nested)).toEqualTypeOf<string[]>();

    expectTypeOf(defaultEntry.pathsOf<NestedModel>((s) => s.nested)).toEqualTypeOf<string[][]>();
    expectTypeOf(defaultEntry.pathsOf(model, (s) => s.nested)).toEqualTypeOf<string[][]>();

    expectTypeOf(
      defaultEntry.pathStringOf<NestedModel>((s) => s.nested.count),
    ).toEqualTypeOf<string>();
    expectTypeOf(defaultEntry.pathStringOf(model, (s) => s.nested.count)).toEqualTypeOf<string>();

    expectTypeOf(defaultEntry.pathStringsOf<NestedModel>((s) => s.nested.count)).toEqualTypeOf<
      string[]
    >();
    expectTypeOf(defaultEntry.pathStringsOf(model, (s) => s.nested.count)).toEqualTypeOf<
      string[]
    >();

    expectTypeOf(
      strictEntry.pathStringOf<NestedModel>((s) => s.nested.count),
    ).toEqualTypeOf<string>();
    expectTypeOf(strictEntry.pathStringOf(model, (s) => s.nested.count)).toEqualTypeOf<string>();

    expectTypeOf(strictEntry.pathStringsOf<NestedModel>((s) => s.nested.count)).toEqualTypeOf<
      string[]
    >();
    expectTypeOf(strictEntry.pathStringsOf(model, (s) => s.nested.count)).toEqualTypeOf<string[]>();
  });
});

describe("ts-nameof-proxy two-argument overload inference", () => {
  test("infers plain object, nested optional, and readonly array selectors", () => {
    const model = createSampleModel();

    defaultEntry.nameOf(model, (s) => {
      expectTypeOf(s).toEqualTypeOf<NestedModel>();
      expectTypeOf(s.tags[0]).toEqualTypeOf<string>();
      expectTypeOf(s.nested.optional?.label).toEqualTypeOf<string | undefined>();
    });

    strictEntry.pathStringOf(model, (s) => {
      expectTypeOf(s).toEqualTypeOf<NestedModel>();
      return s.nested.optional?.label;
    });
  });

  test("resolves function targets via 2-arg overload without ambiguity", () => {
    const callable = createCallableFixture();
    const emptyFn = (): void => {};

    defaultEntry.nameOf(emptyFn, (fn) => {
      expectTypeOf(fn).toEqualTypeOf<() => void>();
      return fn.call;
    });

    defaultEntry.pathOf(callable, (fn) => {
      expectTypeOf(fn).toEqualTypeOf<CallableWithProp>();
      return fn.tag;
    });

    strictEntry.pathStringsOf(callable, (fn) => {
      expectTypeOf(fn).toEqualTypeOf<CallableWithProp>();
      return fn.tag;
    });
  });

  test("infers primitive targets", () => {
    defaultEntry.nameOf("abc", (s) => {
      expectTypeOf(s).toEqualTypeOf<string>();
      return s.length;
    });

    defaultEntry.pathOf(42, (n) => {
      expectTypeOf(n).toEqualTypeOf<number>();
      return n.toFixed;
    });

    strictEntry.pathStringOf(true, (b) => {
      expectTypeOf(b).toEqualTypeOf<boolean>();
      return b.valueOf;
    });
  });

  test("rejects invalid property access, non-function selectors, and generic mismatches", () => {
    const model = createSampleModel();

    // @ts-expect-error non-existent property on inferred target (default entry)
    defaultEntry.nameOf(model, (s) => s.missing);

    // @ts-expect-error non-existent property on inferred target (strict entry)
    strictEntry.pathStringOf(model, (s) => s.missing);

    // @ts-expect-error non-function passed as second argument selector
    defaultEntry.pathsOf(model, "not-a-selector");

    // @ts-expect-error non-function passed as second argument selector (strict entry)
    strictEntry.pathStringsOf(model, 123);

    // @ts-expect-error explicit generic type conflicts with provided target object
    defaultEntry.nameOf<CallableWithProp>(model, (s) => s.tag);
  });
});

describe("ts-nameof-proxy one-argument overload", () => {
  test("propagates explicit <T> to child-returning and multi-chain selectors", () => {
    defaultEntry.pathStringOf<NestedModel>((s) => {
      expectTypeOf(s).toEqualTypeOf<NestedModel>();
      return s.nested.count;
    });

    defaultEntry.pathsOf<NestedModel>((s) => (s.age, s.nested.count));

    strictEntry.pathStringOf<NestedModel>((s) => s.nested.count);
    strictEntry.pathStringsOf<NestedModel>((s) => (s.age, s.nested.count));
  });

  test("rejects missing properties, zero arguments, non-function single args, and extra args", () => {
    const model = createSampleModel();

    // @ts-expect-error non-existent property on explicit <T> (default entry)
    defaultEntry.nameOf<NestedModel>((s) => s.missing);

    // @ts-expect-error non-existent property on explicit <T> (strict entry)
    strictEntry.pathStringOf<NestedModel>((s) => s.missing);

    // @ts-expect-error missing arguments
    defaultEntry.nameOf();

    // @ts-expect-error single argument must be a selector function, not target object
    defaultEntry.nameOf(model);

    // @ts-expect-error single argument must be a selector function, not primitive
    defaultEntry.pathsOf(123);

    // @ts-expect-error single argument must be a selector function on strict entry
    strictEntry.pathStringOf(model);

    // @ts-expect-error extra third argument is not allowed
    defaultEntry.nameOf(model, (s) => s.name, "extra");
  });
});

describe("NameSelector<T> contract", () => {
  test("accepts void block or expression callbacks and checks contravariance", () => {
    const acceptSelector = (selector: NameSelector<NestedModel>): void => {
      defaultEntry.pathsOf<NestedModel>(selector);
    };

    acceptSelector((s) => {
      void s.name;
    });
    acceptSelector((s) => s.nested.count);

    const widerParamSelector: (obj: { name: string }) => void = (obj) => {
      void obj.name;
    };
    acceptSelector(widerParamSelector);

    const narrowerParamSelector: (obj: NestedModel & { extra: number }) => void = (obj) => {
      void obj.extra;
    };
    // @ts-expect-error narrower parameter requirement is not assignable to NameSelector<NestedModel>
    acceptSelector(narrowerParamSelector);
  });
});
