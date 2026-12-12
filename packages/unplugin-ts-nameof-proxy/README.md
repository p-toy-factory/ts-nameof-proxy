# unplugin-ts-nameof-proxy

Compile-time (AOT) bundler plugin for `ts-nameof-proxy`, powered by `unplugin`. It folds static `ts-nameof-proxy` calls into string or array literals at build time and leaves dynamic calls on the runtime proxy.

## Install

```sh
npm install -D unplugin-ts-nameof-proxy
```

## Usage

Import the subpath for your bundler:

### Vite

```ts
// vite.config.ts
import tsNameofProxy from "unplugin-ts-nameof-proxy/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tsNameofProxy()],
});
```

### Rollup / Rolldown

```ts
// rollup.config.js / rolldown.config.js
import tsNameofProxy from "unplugin-ts-nameof-proxy/rollup"; // or /rolldown

export default {
  plugins: [tsNameofProxy()],
};
```

### esbuild

```ts
import { build } from "esbuild";
import tsNameofProxy from "unplugin-ts-nameof-proxy/esbuild";

await build({
  plugins: [tsNameofProxy()],
});
```

### webpack / Rspack

```ts
// webpack.config.js / rspack.config.js
import tsNameofProxy from "unplugin-ts-nameof-proxy/webpack"; // or /rspack

export default {
  plugins: [tsNameofProxy()],
};
```

Other supported subpaths: `unplugin-ts-nameof-proxy/rsbuild`, `unplugin-ts-nameof-proxy/farm`, `unplugin-ts-nameof-proxy/bun`, and `unplugin-ts-nameof-proxy/unloader`. You can also import `{ unplugin }` from `unplugin-ts-nameof-proxy`.

## How folding works

The plugin folds calls to `nameOf`, `namesOf`, `pathOf`, `pathsOf`, `pathStringOf`, and `pathStringsOf` imported from `ts-nameof-proxy` or `ts-nameof-proxy/strict` when the selector is a static expression-bodied arrow function:

```ts
// Input
import { nameOf, pathsOf } from "ts-nameof-proxy";
import { pathStringOf } from "ts-nameof-proxy/strict";

const key = nameOf(student, (s) => s.name.firstName);
const keys = pathsOf<Student>((s) => (s.name, s.name.firstName[0]));
const path = pathStringOf<Record<string, unknown>>((r) => r["a'b"]);

// Output
const key = "firstName";
const keys = [["name"], ["name", "firstName", "0"]];
const path = "['a\\'b']";
```

When you import from `ts-nameof-proxy/strict`, `pathStringOf` and `pathStringsOf` escape `\`, `'`, `\r`, and `\n` in the folded literals to match runtime behavior.

### Supported import forms

The plugin recognizes these import styles for both `ts-nameof-proxy` and `ts-nameof-proxy/strict`:

- Named ESM imports (`import { nameOf, pathStringOf as ps } from "ts-nameof-proxy/strict"`)
- Namespace ESM imports (`import * as np from "ts-nameof-proxy"`)
- TypeScript `import = require(...)` (`import np = require("ts-nameof-proxy/strict")`)
- CommonJS `require(...)`: destructured bindings (`const { nameOf } = require("ts-nameof-proxy")`), namespace bindings (`const np = require("ts-nameof-proxy")`), and direct member calls (`require("ts-nameof-proxy").nameOf(...)`)

After folding, the plugin removes import and `require` bindings whose references were all folded.

Calls with dynamic keys (`s[key]`), block-body arrow functions, or non-arrow selectors stay untouched and use the runtime proxy.
