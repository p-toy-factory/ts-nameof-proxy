import { expect, test } from "vitest";

import { unplugin } from "../src";
import { transform } from "../src/core";

type RawPlugin = {
  transformInclude?: (id: string) => boolean;
  transform?: (code: string, id: string) => Promise<string | null> | string | null;
};

function createPlugin(): RawPlugin {
  return unplugin.raw({}, { framework: "rollup", versions: {} }) as RawPlugin;
}

test("transforms aliased imports while respecting shadowed bindings", () => {
  const output = transform(
    `
    import { nameOf as fieldName } from "ts-nameof-proxy";
    fieldName((value) => value["name"][0]);
    function preserve(fieldName: (selector: unknown) => unknown) {
      return fieldName((value) => value.name);
    }
  `,
    "example.ts",
  );

  expect(output).toContain('"0";');
  expect(output).toContain("return fieldName((value) => value.name);");
});

test("transforms all six APIs in single-arg and two-arg forms", () => {
  const output = transform(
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

  expect(output).toContain('a = "first"');
  expect(output).toContain('b = ["first", "last"]');
  expect(output).toContain('c = ["user", "first"]');
  expect(output).toContain('d = [["user", "last"]]');
  expect(output).toContain(`e = "['user']['first']"`);
  expect(output).toContain(`f = ["['user']['first']", "['user']['last']"]`);
});

test("transforms parenthesized sequence selectors", () => {
  const output = transform(`
    import { namesOf } from "ts-nameof-proxy";
    namesOf((value) => ((value.profile.first, value.profile.last)));
  `);

  expect(output).toContain('["first", "last"]');
});

test("supports TypeScript and TSX inputs including query suffixes", async () => {
  const plugin = createPlugin();
  const tsxCode = `
    import { nameOf } from "ts-nameof-proxy";
    type User = { name: string };
    const view = <div>{nameOf<User>((user) => user.name)}</div>;
  `;

  const directOutput = transform(tsxCode, "example.tsx");
  const pluginOutput = await plugin.transform?.(tsxCode, "/src/example.tsx?v=123#hash");

  expect(directOutput).toContain('<div>{"name"}</div>');
  expect(pluginOutput).toContain('<div>{"name"}</div>');
});

test("ignores type-only imports", () => {
  const output = transform(
    `
    import type { NameSelector, nameOf } from "ts-nameof-proxy";
    import { type pathOf } from "ts-nameof-proxy";
    declare const fake: { nameOf: typeof nameOf; pathOf: typeof pathOf };
    const a = fake.nameOf((x: { name: string }) => x.name);
    const b = pathOf((x: { name: string }) => x.name);
  `,
    "example.ts",
  );

  expect(output).toContain("fake.nameOf");
  expect(output).toContain("pathOf(");
});

test("preserves parse failures", () => {
  expect(() => {
    return transform("const =", "broken.ts");
  }).toThrow(SyntaxError);
});

test("filters supported module ids and skips files without runtime import", async () => {
  const plugin = createPlugin();

  expect(plugin.transformInclude?.("/src/example.ts")).toBe(true);
  expect(plugin.transformInclude?.("/src/example.tsx?v=123")).toBe(true);
  expect(plugin.transformInclude?.("/src/example.mts")).toBe(true);
  expect(plugin.transformInclude?.("/src/example.cts")).toBe(true);
  expect(plugin.transformInclude?.("/src/example.mjs")).toBe(true);
  expect(plugin.transformInclude?.("/src/example.cjs#hash")).toBe(true);
  expect(plugin.transformInclude?.("/src/example.css")).toBe(false);
  expect(plugin.transformInclude?.("/app/node_modules/pkg/index.ts")).toBe(false);

  const untouched = `export const marker = "hello";`;
  expect(await plugin.transform?.(untouched, "/src/untouched.ts")).toBeNull();

  const code = `import { nameOf } from "ts-nameof-proxy"; nameOf((value) => value.name);`;
  expect(await plugin.transform?.(code, "/src/example.ts")).toBe(
    transform(code, "/src/example.ts"),
  );
});
