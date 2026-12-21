import { expect, test } from "vitest";

import { unplugin } from "../src";
import { type TransformOutput, transform } from "../src/core";

function isTransformOutput(value: unknown): value is TransformOutput {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof value.code === "string" &&
    "map" in value &&
    typeof value.map === "object" &&
    value.map !== null
  );
}

async function runRollupTransform(
  code: string,
  id: string,
): Promise<TransformOutput | null | undefined> {
  const plugin = unplugin.rollup();
  if (Array.isArray(plugin)) {
    throw new Error("Expected a single rollup plugin instance.");
  }

  const hook = plugin.transform;
  const handler =
    typeof hook === "function"
      ? hook
      : hook && typeof hook === "object" && typeof hook.handler === "function"
        ? hook.handler
        : undefined;

  if (!handler) {
    throw new Error("Expected rollup plugin transform handler.");
  }

  const result = await Reflect.apply(handler, {}, [code, id]);
  if (result === null || result === undefined || isTransformOutput(result)) {
    return result;
  }
  throw new Error("Unexpected transform hook result shape.");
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
      `const untouched = 'single quotes preserved';`,
      `const folded = "name";`,
    ].join("\n"),
  );
  expect(result!.map.version).toBe(3);
  expect(result!.map.sources).toStrictEqual(["/src/example.ts"]);
  expect(result!.map.sourcesContent).toStrictEqual([source]);
});

test("supports TypeScript and TSX inputs including query suffixes", async () => {
  const tsxCode = `
    import { nameOf } from "ts-nameof-proxy";
    type User = { name: string };
    const view = <div>{nameOf<User>((user) => user.name)}</div>;
  `;

  const directOutput = transform(tsxCode, "example.tsx");
  const pluginOutput = await runRollupTransform(tsxCode, "/src/example.tsx?v=123#hash");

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
  expect(() => transform("const =", "broken.ts")).toThrow(SyntaxError);
});

test("filters supported module ids and skips files without runtime import", async () => {
  const transformCode = `import { nameOf } from "ts-nameof-proxy"; nameOf((value) => value.name);`;

  for (const id of [
    "/src/example.ts",
    "/src/example.tsx?v=123",
    "/src/example.mts",
    "/src/example.mjs",
  ]) {
    const output = await runRollupTransform(transformCode, id);
    expect(output?.code).toContain('"name";');
  }

  const cjsCode = `/* ts-nameof-proxy */\nconst marker = "cjs";`;
  for (const id of ["/src/example.cts", "/src/example.cjs#hash"]) {
    expect(await runRollupTransform(cjsCode, id)).toBeNull();
  }

  for (const excludedId of ["/src/example.css", "/app/node_modules/pkg/index.ts"]) {
    expect(await runRollupTransform(transformCode, excludedId)).toBeUndefined();
  }

  const untouched = `export const marker = "hello";`;
  expect(await runRollupTransform(untouched, "/src/untouched.ts")).toBeUndefined();

  const strictCode = `import { pathStringOf } from "ts-nameof-proxy/strict"; pathStringOf((r) => r["a'b"]);`;
  const strictOutput = await runRollupTransform(strictCode, "/src/strict.ts");
  expect(strictOutput?.code).toContain(`"['a\\\\'b']"`);
});

test("folds ts-nameof-proxy/strict APIs with escaping and supports mixing default + strict", () => {
  const result = transform(
    [
      `import {`,
      `  nameOf,`,
      `  namesOf,`,
      `  pathOf,`,
      `  pathsOf,`,
      `  pathStringOf as strictPathStringOf,`,
      `  pathStringsOf as strictPathStringsOf,`,
      `} from "ts-nameof-proxy/strict";`,
      `import { pathStringOf, pathStringsOf } from "ts-nameof-proxy";`,
      `const n = nameOf((r) => r["a'b"].c);`,
      `const ns = namesOf((r) => (r["a'b"], r.x));`,
      `const p = pathOf((r) => r["a'b"]["c\\\\"]);`,
      `const ps = pathsOf((r) => (r["a'b"], r["e\\nf\\r"]));`,
      `const strictOne = strictPathStringOf((r) => r["a'b"]["c\\\\"]["e\\nf\\r"]);`,
      `const strictMore = strictPathStringOf((r) => r["'a'"]["\\\\\\\\"]["\\\\n"]["\\n"]["a\\\\b'c\\r\\ntail"]);`,
      `const strictMulti = strictPathStringsOf((r) => (r["a']['b"].c, r.a["b']['c"], r.a.b));`,
      `const defaultOne = pathStringOf((r) => r["a'b"]);`,
      `const defaultMulti = pathStringsOf((r) => (r["a'b"], r.a.b));`,
    ].join("\n"),
    "strict-mix.ts",
  );

  expect(result).not.toBeNull();
  const output = result!.code;
  expect(output).not.toContain("ts-nameof-proxy");
  expect(output).toContain(`n = "c"`);
  expect(output).toContain(`ns = ["a'b","x"]`);
  expect(output).toContain(`p = ["a'b","c\\\\"]`);
  expect(output).toContain(`ps = [["a'b"],["e\\nf\\r"]]`);
  expect(output).toContain(`strictOne = "['a\\\\'b']['c\\\\\\\\']['e\\\\nf\\\\r']"`);
  expect(output).toContain(
    `strictMore = "['\\\\'a\\\\'']['\\\\\\\\\\\\\\\\']['\\\\\\\\n']['\\\\n']['a\\\\\\\\b\\\\'c\\\\r\\\\ntail']"`,
  );
  expect(output).toContain(
    `strictMulti = ["['a\\\\'][\\\\'b']['c']","['a']['b\\\\'][\\\\'c']","['a']['b']"]`,
  );
  expect(output).toContain(`defaultOne = "['a'b']"`);
  expect(output).toContain(`defaultMulti = ["['a'b']","['a']['b']"]`);
});

test("folds ESM namespace imports and preserves shadowed, unknown, and optional accesses", () => {
  const result = transform(
    [
      `import * as np from "ts-nameof-proxy";`,
      `import * as s from "ts-nameof-proxy/strict";`,
      `const a = np.nameOf((x) => x.user.name);`,
      `const b = s.pathStringOf((r) => r["a'b"]);`,
      `const c = s["pathStringsOf"]((r) => (r["a\\nb"], r.c));`,
      `const d = np?.nameOf((x) => x.id);`,
      `const e = np.otherHelper((x) => x.id);`,
      `function shadowed(np: { nameOf: (fn: (x: { id: string }) => unknown) => string }) {`,
      `  return np.nameOf((x) => x.id);`,
      `}`,
    ].join("\n"),
    "namespace.ts",
  );

  expect(result).not.toBeNull();
  const output = result!.code;
  expect(output).toContain(`import * as np from "ts-nameof-proxy";`);
  expect(output).not.toContain(`ts-nameof-proxy/strict`);
  expect(output).toContain(`a = "name"`);
  expect(output).toContain(`b = "['a\\\\'b']"`);
  expect(output).toContain(`c = ["['a\\\\nb']","['c']"]`);
  expect(output).toContain(`d = np?.nameOf((x) => x.id);`);
  expect(output).toContain(`e = np.otherHelper((x) => x.id);`);
  expect(output).toContain(`return np.nameOf((x) => x.id);`);
});

test("supports TypeScript import = require and preserves export import =", () => {
  const foldedAndPruned = transform(
    [
      `import np = require("ts-nameof-proxy/strict");`,
      `const value = np.pathStringOf((r) => r["a'b"]);`,
    ].join("\n"),
    "module.cts",
  );

  expect(foldedAndPruned?.code).toBe(`const value = "['a\\\\'b']";`);

  const exportedKept = transform(
    [
      `export import np = require("ts-nameof-proxy");`,
      `const value = np.nameOf((r) => r.id);`,
    ].join("\n"),
    "exported.ts",
  );

  expect(exportedKept?.code).toContain(`export import np = require("ts-nameof-proxy");`);
  expect(exportedKept?.code).toContain(`const value = "id";`);
});

test("folds CommonJS require forms and ignores unsafe or shadowed patterns", () => {
  const result = transform(
    [
      `const { nameOf, "pathStringOf": psAlias, ["namesOf"]: listNames } = require("ts-nameof-proxy/strict");`,
      `const np = require("ts-nameof-proxy");`,
      `const a = nameOf((x) => x.user.name);`,
      `const b = psAlias((r) => r["a'b"]);`,
      `const c = listNames((x) => (x.first, x.last));`,
      `const d = np.pathStringOf((r) => r["a'b"]);`,
      `const e = require("ts-nameof-proxy/strict").pathStringOf((r) => r["a'b"]);`,
      `const f = (require("ts-nameof-proxy/strict")).pathStringsOf((r) => (r["a\\nb"], r.c));`,
      `function withShadowedRequire(require: (id: string) => { nameOf: (fn: unknown) => string }) {`,
      `  const { nameOf: inner } = require("ts-nameof-proxy");`,
      `  return inner((x: { id: string }) => x.id);`,
      `}`,
      `let { pathOf: reassigned } = require("ts-nameof-proxy");`,
      `reassigned = () => ["override"];`,
      `const g = reassigned((x) => x.id);`,
      `let redeclared = require("ts-nameof-proxy");`,
      `{ let redeclared = { nameOf: () => "override" }; const block = redeclared.nameOf((x) => x.id); }`,
      `const { pathOf: defaulted = fallback } = require("ts-nameof-proxy");`,
      `const i = defaulted((x) => x.id);`,
      `export const { nameOf: exportedNameOf } = require("ts-nameof-proxy");`,
      `const j = exportedNameOf((x) => x.id);`,
    ].join("\n"),
    "cjs-cases.ts",
  );

  expect(result).not.toBeNull();
  const output = result!.code;
  expect(output).not.toContain(`"ts-nameof-proxy/strict");`);
  expect(output).not.toContain(`const np = require("ts-nameof-proxy");`);
  expect(output).toContain(`a = "name"`);
  expect(output).toContain(`b = "['a\\\\'b']"`);
  expect(output).toContain(`c = ["first","last"]`);
  expect(output).toContain(`d = "['a'b']"`);
  expect(output).toContain(`e = "['a\\\\'b']"`);
  expect(output).toContain(`f = ["['a\\\\nb']","['c']"]`);
  expect(output).toContain(`return inner((x: { id: string }) => x.id);`);
  expect(output).toContain(`g = reassigned((x) => x.id);`);
  expect(output).toContain(`const block = redeclared.nameOf((x) => x.id);`);
  expect(output).toContain(`i = defaulted((x) => x.id);`);
  expect(output).toContain(`export const { nameOf: exportedNameOf } = require("ts-nameof-proxy");`);
  expect(output).toContain(`j = "id";`);
});

test("prunes only import and require bindings whose references were all folded and keeps rest patterns intact", () => {
  const partialImports = transform(
    [
      `import {`,
      `  nameOf,`,
      `  type NameSelector,`,
      `  namesOf,`,
      `  pathOf,`,
      `  pathsOf,`,
      `  pathStringOf,`,
      `} from "ts-nameof-proxy";`,
      `export { pathOf };`,
      `type SelectorType = NameSelector<{ id: string }>;`,
      `type RefType = typeof pathStringOf;`,
      `const a = nameOf((x) => x.id);`,
      `const b = namesOf(dynSelector);`,
    ].join("\n"),
    "partial-imports.ts",
  );

  expect(partialImports).not.toBeNull();
  expect(partialImports!.code).toBe(
    [
      `import {`,
      `  type NameSelector,`,
      `  namesOf,`,
      `  pathOf,`,
      `  pathsOf,`,
      `  pathStringOf,`,
      `} from "ts-nameof-proxy";`,
      `export { pathOf };`,
      `type SelectorType = NameSelector<{ id: string }>;`,
      `type RefType = typeof pathStringOf;`,
      `const a = "id";`,
      `const b = namesOf(dynSelector);`,
    ].join("\n"),
  );

  const singleLinePartial = transform(
    [
      `import { nameOf, pathOf, pathsOf } from "ts-nameof-proxy";`,
      `const a = nameOf((x) => x.id);`,
      `const b = pathsOf(dyn);`,
      `export { pathOf };`,
    ].join("\n"),
    "single-line-partial.ts",
  );
  expect(singleLinePartial?.code).toContain(`import { pathOf, pathsOf } from "ts-nameof-proxy";`);

  const partialRequires = transform(
    [
      `const { nameOf, pathOf, ...rest } = require("ts-nameof-proxy");`,
      `const { nameOf: foldedName, pathOf: keptPath } = require("ts-nameof-proxy");`,
      `const a = 1, { namesOf } = require("ts-nameof-proxy");`,
      `const r1 = nameOf((x) => x.id);`,
      `const r2 = namesOf((x) => x.id);`,
      `const r3 = foldedName((x) => x.id);`,
      `void pathOf;`,
      `void rest;`,
      `void keptPath;`,
    ].join("\n"),
    "partial-requires.cjs",
  );

  expect(partialRequires).not.toBeNull();
  expect(partialRequires!.code).toBe(
    [
      `const { nameOf, pathOf, ...rest } = require("ts-nameof-proxy");`,
      `const { pathOf: keptPath } = require("ts-nameof-proxy");`,
      `const a = 1;`,
      `const r1 = "id";`,
      `const r2 = ["id"];`,
      `const r3 = "id";`,
      `void pathOf;`,
      `void rest;`,
      `void keptPath;`,
    ].join("\n"),
  );
});

test("prunes default + named and default + namespace imports without merging tokens", () => {
  const defaultAndNamed = transform(
    [
      `import defA, { nameOf } from "ts-nameof-proxy";`,
      `import defB, { pathOf, } from "ts-nameof-proxy";`,
      `import defC,{namesOf}from"ts-nameof-proxy";`,
      `const a = [nameOf((x) => x.a), pathOf((x) => x.b), namesOf((x) => x.c)];`,
      `void [defA, defB, defC];`,
    ].join("\n"),
    "default-named.ts",
  );

  expect(defaultAndNamed?.code).toBe(
    [
      `import defA from "ts-nameof-proxy";`,
      `import defB from "ts-nameof-proxy";`,
      `import defC from"ts-nameof-proxy";`,
      `const a = ["a", ["b"], ["c"]];`,
      `void [defA, defB, defC];`,
    ].join("\n"),
  );

  const defaultAndNamespace = transform(
    [
      `import defA, * as nsA from "ts-nameof-proxy";`,
      `import defB,* as nsB from"ts-nameof-proxy";`,
      `const a = [nsA.nameOf((x) => x.a), nsB.nameOf((x) => x.b)];`,
      `void [defA, defB];`,
    ].join("\n"),
    "default-namespace.ts",
  );

  expect(defaultAndNamespace?.code).toBe(
    [
      `import defA from "ts-nameof-proxy";`,
      `import defB from"ts-nameof-proxy";`,
      `const a = ["a", "b"];`,
      `void [defA, defB];`,
    ].join("\n"),
  );
});

test("prunes trailing comma-list items, contiguous runs, and preserves kept comments", () => {
  const lastNoComma = transform(
    [
      `import { pathOf, nameOf } from "ts-nameof-proxy";`,
      `import {`,
      `  pathOf as keptLine, // keep this comment`,
      `  nameOf as droppedLast // remove this`,
      `} from "ts-nameof-proxy";`,
      `import {`,
      `  pathOf as keptNoComment,`,
      `  nameOf as droppedNoComma // remove this`,
      `} from "ts-nameof-proxy";`,
      `const a = [nameOf((x) => x.a), droppedLast((x) => x.b), droppedNoComma((x) => x.c)];`,
      `void [pathOf, keptLine, keptNoComment];`,
    ].join("\n"),
    "last-no-comma.ts",
  );

  expect(lastNoComma?.code).toBe(
    [
      `import { pathOf } from "ts-nameof-proxy";`,
      `import {`,
      `  pathOf as keptLine // keep this comment`,
      `} from "ts-nameof-proxy";`,
      `import {`,
      `  pathOf as keptNoComment`,
      `} from "ts-nameof-proxy";`,
      `const a = ["a", "b", "c"];`,
      `void [pathOf, keptLine, keptNoComment];`,
    ].join("\n"),
  );

  const lastWithComma = transform(
    [
      `import { pathOf, nameOf, } from "ts-nameof-proxy";`,
      `import {`,
      `  pathOf as keptLine, // keep this comment`,
      `  nameOf as droppedLast, // remove this`,
      `} from "ts-nameof-proxy";`,
      `const a = [nameOf((x) => x.a), droppedLast((x) => x.b)];`,
      `void [pathOf, keptLine];`,
    ].join("\n"),
    "last-with-comma.ts",
  );

  expect(lastWithComma?.code).toBe(
    [
      `import { pathOf, } from "ts-nameof-proxy";`,
      `import {`,
      `  pathOf as keptLine, // keep this comment`,
      `} from "ts-nameof-proxy";`,
      `const a = ["a", "b"];`,
      `void [pathOf, keptLine];`,
    ].join("\n"),
  );

  const contiguousRun = transform(
    [
      `import { nameOf, namesOf, pathOf, pathStringOf, pathStringsOf } from "ts-nameof-proxy";`,
      `const a = [nameOf((x) => x.a), namesOf((x) => x.b), pathStringOf((x) => x.c), pathStringsOf((x) => x.d)];`,
      `void pathOf;`,
    ].join("\n"),
    "contiguous-run.ts",
  );

  expect(contiguousRun?.code).toBe(
    [
      `import { pathOf } from "ts-nameof-proxy";`,
      `const a = ["a", ["b"], "['c']", ["['d']"]];`,
      `void pathOf;`,
    ].join("\n"),
  );
});

test("keeps non-removable, minified, using, and var require declarations valid", () => {
  const result = transform(
    [
      `const{nameOf}=require("ts-nameof-proxy"),a=1;`,
      `let x = "";`,
      `for (const np = require("ts-nameof-proxy"); x === ""; x = np.nameOf((u) => u.id)) {}`,
      `{`,
      `  using disposed = require("ts-nameof-proxy");`,
      `  void disposed.nameOf((u) => u.id);`,
      `}`,
      `if (false) {`,
      `  var hoisted = require("ts-nameof-proxy");`,
      `}`,
      `const fromVar = hoisted.nameOf((u) => u.id);`,
      `const folded = nameOf((u) => u.id);`,
      `void [a, fromVar];`,
    ].join("\n"),
    "require-guards.ts",
  );

  expect(result).not.toBeNull();
  expect(result!.code).toBe(
    [
      `const a=1;`,
      `let x = "";`,
      `for (const np = require("ts-nameof-proxy"); x === ""; x = "id") {}`,
      `{`,
      `  using disposed = require("ts-nameof-proxy");`,
      `  void disposed.nameOf((u) => u.id);`,
      `}`,
      `if (false) {`,
      `  var hoisted = require("ts-nameof-proxy");`,
      `}`,
      `const fromVar = hoisted.nameOf((u) => u.id);`,
      `const folded = "id";`,
      `void [a, fromVar];`,
    ].join("\n"),
  );
});

test.each([
  {
    name: "bracket continuation after require",
    id: "asi-bracket.js",
    source: [
      `const x = foo`,
      `const np = require("ts-nameof-proxy");`,
      `[np.nameOf((u) => u.a)].map(String)`,
    ].join("\n"),
    expected: [`const x = foo`, `;`, `["a"].map(String)`].join("\n"),
  },
  {
    name: "consecutive import and import = before regex and paren",
    id: "asi-consecutive.ts",
    source: [
      `const x = foo`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `import strictNs = require("ts-nameof-proxy/strict");`,
      `/a/.test(nameOf((u) => u.a) + strictNs.pathStringOf((u) => u.a))`,
      `const y = bar`,
      `import { namesOf } from "ts-nameof-proxy";`,
      `(console.log)(namesOf((u) => u.b))`,
    ].join("\n"),
    expected: [
      `const x = foo`,
      `;`,
      `/a/.test("a" + "['a']")`,
      `const y = bar`,
      `;`,
      `(console.log)(["b"])`,
    ].join("\n"),
  },
  {
    name: "JSX continuation",
    id: "asi-jsx.tsx",
    source: [
      `const x = a`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `<div>{nameOf((u: { a: string }) => u.a)}</div>`,
    ].join("\n"),
    expected: [`const x = a`, `;`, `<div>{"a"}</div>`].join("\n"),
  },
  {
    name: "TS type assertion continuation",
    id: "asi-type-assertion.ts",
    source: [
      `const x = a`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `<string>nameOf((u: { a: string }) => u.a)`,
    ].join("\n"),
    expected: [`const x = a`, `;`, `<string>"a"`].join("\n"),
  },
  {
    name: "template literal continuation",
    id: "asi-template.ts",
    source: [
      `const x = a`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `\`\${nameOf((u) => u.id)}\``,
    ].join("\n"),
    expected: [`const x = a`, `;`, `\`\${"id"}\``].join("\n"),
  },
  {
    name: "unary plus continuation",
    id: "asi-unary-plus.ts",
    source: [
      `const x = a`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `+nameOf((u) => u.id)`,
    ].join("\n"),
    expected: [`const x = a`, `;`, `+"id"`].join("\n"),
  },
  {
    name: "unary minus continuation",
    id: "asi-unary-minus.ts",
    source: [
      `const x = a`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `-nameOf((u) => u.id)`,
    ].join("\n"),
    expected: [`const x = a`, `;`, `-"id"`].join("\n"),
  },
  {
    name: "prefix increment is not guarded",
    id: "asi-pre-inc.ts",
    source: [
      `let n = 0`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `++n`,
      `const a = nameOf((u) => u.id);`,
    ].join("\n"),
    expected: [`let n = 0`, `++n`, `const a = "id";`].join("\n"),
  },
  {
    name: "prefix decrement is not guarded",
    id: "asi-pre-dec.ts",
    source: [
      `let n = 0`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `--n`,
      `const a = nameOf((u) => u.id);`,
    ].join("\n"),
    expected: [`let n = 0`, `--n`, `const a = "id";`].join("\n"),
  },
  {
    name: "block brace previous token is ASI-safe",
    id: "asi-safe-brace.ts",
    source: [
      `{`,
      `  const np = require("ts-nameof-proxy");`,
      `  [np.nameOf((u) => u.id)].map(String);`,
      `}`,
    ].join("\n"),
    expected: [`{`, `  ["id"].map(String);`, `}`].join("\n"),
  },
  {
    name: "switch case colon previous token is ASI-safe",
    id: "asi-safe-colon.ts",
    source: [
      `switch (x) {`,
      `  case 1:`,
      `    const np = require("ts-nameof-proxy");`,
      `    [np.nameOf((u) => u.id)].map(String);`,
      `}`,
    ].join("\n"),
    expected: [`switch (x) {`, `  case 1:`, `    ["id"].map(String);`, `}`].join("\n"),
  },
  {
    name: "hashbang before pruned import does not emit spurious semicolon",
    id: "asi-hashbang.ts",
    source: [
      `#!/usr/bin/env node`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `[nameOf((u) => u.id)].map(String);`,
    ].join("\n"),
    expected: [`#!/usr/bin/env node`, `["id"].map(String);`].join("\n"),
  },
])("handles ASI boundary: $name", ({ id, source, expected }) => {
  expect(transform(source, id)?.code).toBe(expected);
});

test("enforces call-target and selector guard boundaries", () => {
  const result = transform(
    [
      `import * as np from "ts-nameof-proxy";`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `import type * as typeNs from "ts-nameof-proxy";`,
      `export import type exportTypeNs = require("ts-nameof-proxy");`,
      `declare const args: unknown[];`,
      `const a = nameOf?.((s) => s.a);`,
      `const b = np.nameOf?.((s) => s.a);`,
      `const c = (nameOf)((s) => s.a);`,
      `const d = (np).nameOf((s) => s.a);`,
      `const e = nameOf(...args, (s) => s.a);`,
      `const f = nameOf(async (s) => s.a);`,
      `const g = require?.("ts-nameof-proxy").nameOf((s) => s.a);`,
      `const h = require("ts-nameof-proxy", true).nameOf((s) => s.a);`,
      `type T = typeNs.NameSelector<{ a: string }>;`,
      `void [a, b, e, f, g, h];`,
    ].join("\n"),
    "guard-boundaries.ts",
  );

  expect(result).not.toBeNull();
  const output = result!.code;
  expect(output).toContain(`import * as np from "ts-nameof-proxy";`);
  expect(output).toContain(`import { nameOf } from "ts-nameof-proxy";`);
  expect(output).toContain(`import type * as typeNs from "ts-nameof-proxy";`);
  expect(output).toContain(`export import type exportTypeNs = require("ts-nameof-proxy");`);
  expect(output).toContain(`const a = nameOf?.((s) => s.a);`);
  expect(output).toContain(`const b = np.nameOf?.((s) => s.a);`);
  expect(output).toContain(`const c = "a";`);
  expect(output).toContain(`const d = "a";`);
  expect(output).toContain(`const e = nameOf(...args, (s) => s.a);`);
  expect(output).toContain(`const f = nameOf(async (s) => s.a);`);
  expect(output).toContain(`const g = require?.("ts-nameof-proxy").nameOf((s) => s.a);`);
  expect(output).toContain(`const h = require("ts-nameof-proxy", true).nameOf((s) => s.a);`);
});

test("retains namespace imports and import = require when referenced in type positions", () => {
  const esmNamespace = transform(
    [
      `import * as np from "ts-nameof-proxy";`,
      `type S = np.NameSelector<{ id: string }>;`,
      `const a = np.nameOf((x) => x.id);`,
    ].join("\n"),
    "ns-type-esm.ts",
  );

  expect(esmNamespace?.code).toBe(
    [
      `import * as np from "ts-nameof-proxy";`,
      `type S = np.NameSelector<{ id: string }>;`,
      `const a = "id";`,
    ].join("\n"),
  );

  const importEqualsNamespace = transform(
    [
      `import np = require("ts-nameof-proxy");`,
      `type S = np.NameSelector<{ id: string }>;`,
      `const a = np.nameOf((x) => x.id);`,
    ].join("\n"),
    "ns-type-import-equals.ts",
  );

  expect(importEqualsNamespace?.code).toBe(
    [
      `import np = require("ts-nameof-proxy");`,
      `type S = np.NameSelector<{ id: string }>;`,
      `const a = "id";`,
    ].join("\n"),
  );
});

test("handles nested require declarations inside folded calls", () => {
  const nestedResult = transform(
    [
      `import { nameOf } from "ts-nameof-proxy";`,
      `const value = nameOf((() => {`,
      `  const { pathOf } = require("ts-nameof-proxy");`,
      `  return { id: pathOf((x) => x.nested) };`,
      `})(), (x) => x.id);`,
    ].join("\n"),
    "nested-iife.ts",
  );

  expect(nestedResult?.code).toBe(`const value = "id";`);
});

test("returns null when imports or require bindings are never folded", () => {
  const unusedImports = transform(
    [
      `import { nameOf } from "ts-nameof-proxy";`,
      `import { pathStringOf } from "ts-nameof-proxy/strict";`,
      `export const ok = true;`,
    ].join("\n"),
    "unused-only.ts",
  );
  expect(unusedImports).toBeNull();

  const unusedRequire = transform(
    [`const { nameOf } = require("ts-nameof-proxy");`, `export const ok = nameOf;`].join("\n"),
    "unused-require.cjs",
  );
  expect(unusedRequire).toBeNull();
});

test("matches runtime ts-nameof-proxy behavior for CommonJS require and rest destructuring", async () => {
  const defaultRuntime = await import("ts-nameof-proxy");
  const strictRuntime = await import("ts-nameof-proxy/strict");
  const mockModules: Record<string, unknown> = {
    "ts-nameof-proxy": { ...defaultRuntime },
    "ts-nameof-proxy/strict": { ...strictRuntime },
  };
  const evalCjs = (code: string): Record<string, unknown> => {
    const exportsObj: Record<string, unknown> = {};
    const mockRequire = (specifier: string): unknown => {
      const mod = mockModules[specifier];
      if (!mod) {
        throw new Error(`Unexpected module specifier: ${specifier}`);
      }
      return mod;
    };
    const runner = new Function("require", "exports", code);
    Reflect.apply(runner, undefined, [mockRequire, exportsObj]);
    return exportsObj;
  };

  const cjsSource = [
    `const { pathStringOf: defaultPathStringOf } = require("ts-nameof-proxy");`,
    `const { pathStringOf: strictPathStringOf } = require("ts-nameof-proxy/strict");`,
    `const { nameOf: restNameOf, ...restProps } = require("ts-nameof-proxy");`,
    `const strictNs = require("ts-nameof-proxy/strict");`,
    `exports.destructuredDefaultPathString = defaultPathStringOf((a) => a.profile["it's"]);`,
    `exports.destructuredStrictPathString = strictPathStringOf((a) => a.profile["it's"]);`,
    `exports.restName = restNameOf((a) => a.id);`,
    `exports.restExcludesNameOf = "nameOf" in restProps;`,
    `exports.restHasPathOf = "pathOf" in restProps;`,
    `exports.namespaceStrictPathString = strictNs.pathStringOf((a) => a.profile["a\\\\b"]);`,
    `exports.directStrictPathStrings = require("ts-nameof-proxy/strict").pathStringsOf(`,
    `  (a) => (a.profile["a']['b"], a.profile["e\\nf\\r"]),`,
    `);`,
  ].join("\n");

  const transformed = transform(cjsSource, "cjs-parity.cjs");
  expect(transformed).not.toBeNull();
  expect(transformed!.code).toContain(
    `const { nameOf: restNameOf, ...restProps } = require("ts-nameof-proxy");`,
  );
  expect(transformed!.code).not.toContain(`require("ts-nameof-proxy/strict")`);

  const runtimeExports = evalCjs(cjsSource);
  const transformedExports = evalCjs(transformed!.code);
  expect(transformedExports).toStrictEqual(runtimeExports);
  expect(transformedExports.restExcludesNameOf).toBe(false);
  expect(transformedExports.restHasPathOf).toBe(true);
});

test("folds erased TypeScript wrappers in selectors and callees while preserving optional chains", () => {
  const result = transform(
    [
      `import { nameOf, namesOf, pathOf } from "ts-nameof-proxy";`,
      `declare const obj: { user?: { name: string; first: string; last: string } };`,
      `const a = nameOf<typeof obj>((x) => x.user!.name);`,
      `const b = pathOf<typeof obj>((x) => (x.user as { name: string }).name);`,
      `const c = (nameOf as typeof nameOf)((x) => x.user!.name);`,
      `const d = nameOf(((x: { user: { name: string } }) => x.user.name));`,
      `const e = nameOf<typeof obj>(((x) => x.user!.name) satisfies (x: typeof obj) => string);`,
      `const f = namesOf((value) => ((value.profile.first, value.profile.last)));`,
      `const g = nameOf<typeof obj>(<(x: typeof obj) => unknown>((x) => x.user!.name));`,
      `const h = (nameOf<typeof obj>)((x) => x.user!.name);`,
      `const i = nameOf<typeof obj>((x) => x.user?.name);`,
    ].join("\n"),
    "ts-wrappers.ts",
  );

  expect(result).not.toBeNull();
  expect(result!.code).toBe(
    [
      `import { nameOf } from "ts-nameof-proxy";`,
      `declare const obj: { user?: { name: string; first: string; last: string } };`,
      `const a = "name";`,
      `const b = ["user","name"];`,
      `const c = "name";`,
      `const d = "name";`,
      `const e = "name";`,
      `const f = ["first","last"];`,
      `const g = "name";`,
      `const h = "name";`,
      `const i = nameOf<typeof obj>((x) => x.user?.name);`,
    ].join("\n"),
  );

  const wrappedRequire = transform(
    [
      `const { nameOf } = require("ts-nameof-proxy") as typeof import("ts-nameof-proxy");`,
      `const np = require("ts-nameof-proxy")!;`,
      `export const first = nameOf((x: { a: string }) => x.a);`,
      `export const second = np.pathOf((x: { b: string }) => x.b);`,
    ].join("\n"),
    "wrapped-require.ts",
  );

  expect(wrappedRequire?.code).toBe(
    [`export const first = "a";`, `export const second = ["b"];`].join("\n"),
  );
});

test("folds and prunes CommonJS modules with top-level return", () => {
  const cjsResult = transform(
    [`const { nameOf } = require("ts-nameof-proxy");`, `return nameOf((u) => u.id);`].join("\n"),
    "top-level-return.cjs",
  );
  expect(cjsResult?.code).toBe(`return "id";`);

  const ctsResult = transform(
    [
      `const { pathOf } = require("ts-nameof-proxy");`,
      `return pathOf((u: { user: { id: string } }) => u.user.id);`,
    ].join("\n"),
    "top-level-return.cts",
  );
  expect(ctsResult?.code).toBe(`return ["user","id"];`);
});

test("handles comments around import commas and closing braces", () => {
  const defaultAndNamed = transform(
    [
      `import def, { nameOf /* c */ , /* d */ } from "ts-nameof-proxy";`,
      `const a = nameOf((x) => x.id);`,
      `void def;`,
    ].join("\n"),
    "comment-close-brace.ts",
  );
  expect(defaultAndNamed?.code).toBe(
    [`import def from "ts-nameof-proxy";`, `const a = "id";`, `void def;`].join("\n"),
  );

  const partialWithComment = transform(
    [
      `import { nameOf /* c */ , pathOf } from "ts-nameof-proxy";`,
      `const a = nameOf((x) => x.id);`,
      `void pathOf;`,
    ].join("\n"),
    "comment-comma.ts",
  );
  expect(partialWithComment?.code).toBe(
    [`import { pathOf } from "ts-nameof-proxy";`, `const a = "id";`, `void pathOf;`].join("\n"),
  );
});

test("retains imports referenced by export { type ... } and export =", () => {
  const exportType = transform(
    [
      `import { nameOf, pathOf } from "ts-nameof-proxy";`,
      `export { type pathOf };`,
      `const a = nameOf((x) => x.id);`,
    ].join("\n"),
    "export-type-spec.ts",
  );
  expect(exportType?.code).toBe(
    [
      `import { pathOf } from "ts-nameof-proxy";`,
      `export { type pathOf };`,
      `const a = "id";`,
    ].join("\n"),
  );

  const exportAssign = transform(
    [
      `import np = require("ts-nameof-proxy");`,
      `const a = np.nameOf((x) => x.id);`,
      `export = np;`,
    ].join("\n"),
    "export-assign.cts",
  );
  expect(exportAssign?.code).toBe(
    [`import np = require("ts-nameof-proxy");`, `const a = "id";`, `export = np;`].join("\n"),
  );
});

test("folds string-literal named ESM imports", () => {
  const result = transform(
    [`import { "nameOf" as fn } from "ts-nameof-proxy";`, `const a = fn((x) => x.user.name);`].join(
      "\n",
    ),
    "string-import.ts",
  );
  expect(result?.code).toBe(`const a = "name";`);
});

test.each([
  {
    id: "/src/Example.TS",
    source: `import { nameOf } from "ts-nameof-proxy";\nconst a: string = nameOf<{ id: string }>((u) => u.id);`,
    expected: `const a: string = "id";`,
  },
  {
    id: "/src/Example.TSX",
    source: `import { nameOf } from "ts-nameof-proxy";\nconst v = <div>{nameOf<{ id: string }>((u) => u.id)}</div>;`,
    expected: `const v = <div>{"id"}</div>;`,
  },
  {
    id: "/src/Example.JSX",
    source: `import { nameOf } from "ts-nameof-proxy";\nconst v = <div>{nameOf((u) => u.id)}</div>;`,
    expected: `const v = <div>{"id"}</div>;`,
  },
  {
    id: "/src/Example.CTS",
    source: `const { pathOf } = require("ts-nameof-proxy");\nreturn pathOf((u: { id: string }) => u.id);`,
    expected: `return ["id"];`,
  },
])("supports uppercase file extensions for $id", async ({ id, source, expected }) => {
  expect(transform(source, id)?.code).toBe(expected);
  const pluginOutput = await runRollupTransform(source, id);
  expect(pluginOutput?.code).toBe(expected);
  expect(pluginOutput?.map.sources).toStrictEqual([id]);
});

test("preserves token boundaries around Unicode-escaped identifiers", () => {
  const bracedLeft = transform(
    [
      `import a\\u{61},{nameOf}from"ts-nameof-proxy";`,
      `const x = nameOf((u) => u.id);`,
      `void a\\u{61};`,
    ].join("\n"),
    "unicode-left.ts",
  );
  expect(bracedLeft?.code).toBe(
    [`import a\\u{61} from"ts-nameof-proxy";`, `const x = "id";`, `void a\\u{61};`].join("\n"),
  );

  const escapedRight = transform(
    [
      `const{nameOf}=require("ts-nameof-proxy"),\\u0061=1;`,
      `const x = nameOf((u) => u.id);`,
      `void \\u0061;`,
    ].join("\n"),
    "unicode-right.cjs",
  );
  expect(escapedRight?.code).toBe(
    [`const \\u0061=1;`, `const x = "id";`, `void \\u0061;`].join("\n"),
  );
});

test("leaves ambient declare module imports untouched regardless of require substring", () => {
  const esmAmbient = [
    `declare module "foo" {`,
    `  import { nameOf } from "ts-nameof-proxy";`,
    `  export const x = nameOf((u) => u.id);`,
    `}`,
  ].join("\n");
  expect(transform(esmAmbient, "ambient.d.ts")).toBeNull();
  expect(transform(`// require\n${esmAmbient}`, "ambient-comment.d.ts")).toBeNull();

  const importEqualsAmbient = [
    `declare module "foo" {`,
    `  import np = require("ts-nameof-proxy");`,
    `  export const x = np.nameOf((u) => u.id);`,
    `}`,
  ].join("\n");
  expect(transform(importEqualsAmbient, "ambient-equals.d.ts")).toBeNull();
});

test("prunes CRLF lines and preserves inline comment after comma in single-line lists", () => {
  const crlf = transform(
    [
      `import {`,
      `  nameOf,`,
      `  pathOf,`,
      `} from "ts-nameof-proxy";`,
      `import { namesOf } from "ts-nameof-proxy";`,
      `const a = [nameOf((u) => u.a), namesOf((u) => u.b)];`,
      `void pathOf;`,
    ].join("\r\n"),
    "crlf.ts",
  );
  expect(crlf?.code).toBe(
    [
      `import {`,
      `  pathOf,`,
      `} from "ts-nameof-proxy";`,
      `const a = ["a", ["b"]];`,
      `void pathOf;`,
    ].join("\r\n"),
  );

  const inlineCommaComment = transform(
    [
      `import { pathOf, /* keep */ nameOf } from "ts-nameof-proxy";`,
      `const a = nameOf((u) => u.id);`,
      `void pathOf;`,
    ].join("\n"),
    "inline-comma-comment.ts",
  );
  expect(inlineCommaComment?.code).toBe(
    [
      `import { pathOf /* keep */  } from "ts-nameof-proxy";`,
      `const a = "id";`,
      `void pathOf;`,
    ].join("\n"),
  );
});

test("prunes require statements in block, switch, and static blocks and partial for-init patterns", () => {
  const result = transform(
    [
      `for (let { nameOf, pathOf } = require("ts-nameof-proxy"), i = 0; i < 1; i++) {`,
      `  void [nameOf((u) => u.a), pathOf];`,
      `}`,
      `{`,
      `  const np = require("ts-nameof-proxy");`,
      `  void np.nameOf((u) => u.b);`,
      `}`,
      `switch (1) {`,
      `  case 1:`,
      `    const s = require("ts-nameof-proxy");`,
      `    void s.nameOf((u) => u.c);`,
      `}`,
      `class Holder {`,
      `  static {`,
      `    const np = require("ts-nameof-proxy");`,
      `    void np.nameOf((u) => u.d);`,
      `  }`,
      `}`,
    ].join("\n"),
    "scopes.ts",
  );

  expect(result?.code).toBe(
    [
      `for (let { pathOf } = require("ts-nameof-proxy"), i = 0; i < 1; i++) {`,
      `  void ["a", pathOf];`,
      `}`,
      `{`,
      `  void "b";`,
      `}`,
      `switch (1) {`,
      `  case 1:`,
      `    void "c";`,
      `}`,
      `class Holder {`,
      `  static {`,
      `    void "d";`,
      `  }`,
      `}`,
    ].join("\n"),
  );
});

test("preserves calls with extra selector parameters or more than two arguments", () => {
  const result = transform(
    [
      `import { nameOf } from "ts-nameof-proxy";`,
      `declare const obj: { id: string };`,
      `declare const args: unknown[];`,
      `declare function sideEffect(): unknown;`,
      `const a = nameOf((u, y = sideEffect()) => u.id);`,
      `const b = nameOf(obj, (u) => u.id, ...args);`,
      `const c = nameOf(obj, (u) => u.id, sideEffect());`,
    ].join("\n"),
    "extra-args.ts",
  );

  expect(result).toBeNull();
});

test("handles astral UTF-16 surrogate pairs before folded calls and pruned imports", () => {
  const result = transform(
    [
      `const icon = "🚀𠮷";`,
      `import { nameOf } from "ts-nameof-proxy";`,
      `const label = "𠮷" + nameOf((u) => u.id);`,
      `void [icon, label];`,
    ].join("\n"),
    "surrogate.ts",
  );

  expect(result?.code).toBe(
    [`const icon = "🚀𠮷";`, `const label = "𠮷" + "id";`, `void [icon, label];`].join("\n"),
  );
});
