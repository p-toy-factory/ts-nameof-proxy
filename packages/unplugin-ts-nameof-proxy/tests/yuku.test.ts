import { expect, test } from "vitest";

import { unplugin } from "../src";
import { type TransformOutput, transform } from "../src/core";

type RollupTransformResult = TransformOutput | null | undefined;

type RollupPluginWithTransform = {
  transform?: {
    handler: (code: string, id: string) => Promise<RollupTransformResult> | RollupTransformResult;
  };
};

function createRollupPlugin(): RollupPluginWithTransform {
  return unplugin.rollup() as RollupPluginWithTransform;
}

test("transforms aliased imports while respecting shadowed bindings", () => {
  const result = transform(
    `
    import { nameOf as fieldName } from "ts-nameof-proxy";
    fieldName((value) => value["name"][0]);
    function preserve(fieldName: (selector: unknown) => unknown) {
      return fieldName((value) => value.name);
    }
  `,
    "example.ts",
  );

  expect(result?.code).toContain('"0";');
  expect(result?.code).toContain("return fieldName((value) => value.name);");
});

test("transforms all six APIs in single-arg and two-arg forms", () => {
  const result = transform(
    `
    import {
      nameOf,
      namesOf,
      pathOf,
      pathsOf,
      pathStringOf,
      pathStringsOf,
    } from "ts-nameof-proxy";
    declare const model: { user: { first: string; last: string } };
    const a = nameOf(model, (m) => m.user.first);
    const b = namesOf<typeof model>((m) => (m.user.first, m.user.last));
    const c = pathOf(model, (m) => m.user.first);
    const d = pathsOf(model, (m) => m.user.last);
    const e = pathStringOf<typeof model>((m) => m.user.first);
    const f = pathStringsOf(model, (m) => (m.user.first, m.user.last));
  `,
    "example.ts",
  );

  expect(result?.code).toContain('a = "first"');
  expect(result?.code).toContain('b = ["first","last"]');
  expect(result?.code).toContain('c = ["user","first"]');
  expect(result?.code).toContain('d = [["user","last"]]');
  expect(result?.code).toContain(`e = "['user']['first']"`);
  expect(result?.code).toContain(`f = ["['user']['first']","['user']['last']"]`);
});

test("transforms parenthesized sequence selectors", () => {
  const result = transform(`
    import { namesOf } from "ts-nameof-proxy";
    namesOf((value) => ((value.profile.first, value.profile.last)));
  `);

  expect(result?.code).toContain('["first","last"]');
});

test("skips inner foldable calls inside an already-folded call without overlap", () => {
  const result = transform(`
    import { nameOf } from "ts-nameof-proxy";
    const result = nameOf(nameOf((m) => m.a), (m) => m.b);
  `);

  expect(result?.code).toContain('const result = "b";');
});

test("emits a V3 source map and preserves comments and untouched lines verbatim", () => {
  const source = [
    "// leading comment with 中文",
    `import { nameOf } from "ts-nameof-proxy";`,
    `const untouched = 'single quotes preserved';`,
    `const folded = nameOf((value) => value.profile.name);`,
  ].join("\n");

  const result = transform(source, "/src/example.ts?v=1#hash");

  expect(result).not.toBeNull();
  expect(result!.code).toBe(
    [
      "// leading comment with 中文",
      `import { nameOf } from "ts-nameof-proxy";`,
      `const untouched = 'single quotes preserved';`,
      `const folded = "name";`,
    ].join("\n"),
  );
  expect(result!.map.version).toBe(3);
  expect(result!.map.sources).toStrictEqual(["/src/example.ts"]);
  expect(result!.map.sourcesContent).toStrictEqual([source]);
});

test("supports TypeScript and TSX inputs including query suffixes", async () => {
  const plugin = createRollupPlugin();
  const tsxCode = `
    import { nameOf } from "ts-nameof-proxy";
    type User = { name: string };
    const view = <div>{nameOf<User>((user) => user.name)}</div>;
  `;

  const directOutput = transform(tsxCode, "example.tsx");
  const pluginOutput = await plugin.transform?.handler.call(
    {},
    tsxCode,
    "/src/example.tsx?v=123#hash",
  );

  expect(directOutput?.code).toContain('<div>{"name"}</div>');
  expect(pluginOutput?.code).toContain('<div>{"name"}</div>');
  expect(pluginOutput?.map.sources).toStrictEqual(["/src/example.tsx"]);
});

test("ignores type-only imports", () => {
  const result = transform(
    `
    import type { NameSelector, nameOf } from "ts-nameof-proxy";
    import { type pathOf } from "ts-nameof-proxy";
    declare const fake: { nameOf: typeof nameOf; pathOf: typeof pathOf };
    const a = fake.nameOf((x: { name: string }) => x.name);
    const b = pathOf((x: { name: string }) => x.name);
  `,
    "example.ts",
  );

  expect(result).toBeNull();
});

test("preserves parse failures", () => {
  expect(() => {
    return transform("const =", "broken.ts");
  }).toThrow(SyntaxError);
});

test("filters supported module ids and skips files without runtime import", async () => {
  const plugin = createRollupPlugin();
  const transformCode = `import { nameOf } from "ts-nameof-proxy"; nameOf((value) => value.name);`;

  for (const id of [
    "/src/example.ts",
    "/src/example.tsx?v=123",
    "/src/example.mts",
    "/src/example.mjs",
  ]) {
    const output = await plugin.transform?.handler.call({}, transformCode, id);
    expect(output?.code).toContain('"name";');
  }

  const cjsCode = `/* ts-nameof-proxy */\nconst marker = "cjs";`;
  for (const id of ["/src/example.cts", "/src/example.cjs#hash"]) {
    expect(await plugin.transform?.handler.call({}, cjsCode, id)).toBeNull();
  }

  for (const excludedId of ["/src/example.css", "/app/node_modules/pkg/index.ts"]) {
    expect(await plugin.transform?.handler.call({}, transformCode, excludedId)).toBeUndefined();
  }

  const untouched = `export const marker = "hello";`;
  expect(await plugin.transform?.handler.call({}, untouched, "/src/untouched.ts")).toBeUndefined();
});
