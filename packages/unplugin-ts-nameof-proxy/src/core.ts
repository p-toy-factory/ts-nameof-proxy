import MagicString, { type SourceMap } from "magic-string";
import {
  type Binding,
  BindingFlags,
  type CallExpression,
  type Expression,
  type Import,
  type MemberExpression,
  type Node,
  parse,
  type SourceFile,
  type Span,
  type Super,
  type VariableDeclaration,
  type VariableDeclarator,
  walk,
} from "yuku";
import { is, unwrap } from "yuku/utils";

import { type ParsedRequireDeclarator, type PrunableRequireVar, planPruningEdits } from "./prune";

type EntryMode = "default" | "strict";

type FunctionName = "nameOf" | "namesOf" | "pathOf" | "pathsOf" | "pathStringOf" | "pathStringsOf";

const FUNCTION_NAMES: ReadonlySet<string> = new Set<FunctionName>([
  "nameOf",
  "namesOf",
  "pathOf",
  "pathsOf",
  "pathStringOf",
  "pathStringsOf",
]);

const REMOVABLE_DECLARATION_PARENTS = [
  "Program",
  "BlockStatement",
  "SwitchCase",
  "TSModuleBlock",
] as const;

const strictEscapePattern = /[\\'\r\n]/g;
const strictEscapes: Record<string, string> = {
  "\\": "\\\\",
  "'": "\\'",
  "\r": "\\r",
  "\n": "\\n",
};

function resolveEntryMode(specifier: string): EntryMode | undefined {
  if (specifier === "ts-nameof-proxy") {
    return "default";
  }
  if (specifier === "ts-nameof-proxy/strict") {
    return "strict";
  }
  return undefined;
}

function escapeStrictSegment(segment: string): string {
  return segment.replace(strictEscapePattern, (char) => strictEscapes[char] ?? char);
}

function stripQueryAndHash(id: string): string {
  return id.replace(/[?#].*$/, "");
}

function toPathString(path: string[], mode: EntryMode): string {
  const segments = mode === "strict" ? path.map(escapeStrictSegment) : path;
  return `['${segments.join("']['")}']`;
}

function isFunctionName(name: string): name is FunctionName {
  return FUNCTION_NAMES.has(name);
}

/**
 * Project the property paths collected from a selector into the value each
 * compile-time API would return. For example, `[["user", "name"]]` becomes
 * `"name"` for `nameOf`, `["user", "name"]` for `pathOf`, and
 * `"['user']['name']"` for `pathStringOf`.
 */
function projectSelectorPaths(name: FunctionName, mode: EntryMode, paths: string[][]): unknown {
  switch (name) {
    case "nameOf":
      return paths[0]![paths[0]!.length - 1]!;
    case "namesOf":
      return paths.map((path) => path[path.length - 1]!);
    case "pathOf":
      return paths[0]!;
    case "pathsOf":
      return paths;
    case "pathStringOf":
      return toPathString(paths[0]!, mode);
    case "pathStringsOf":
      return paths.map((path) => toPathString(path, mode));
  }
}

interface FunctionBinding {
  readonly name: FunctionName;
  readonly mode: EntryMode;
}

interface RequireBindings {
  readonly functions: ReadonlyMap<Binding, FunctionBinding>;
  readonly namespaces: ReadonlyMap<Binding, EntryMode>;
  readonly calls: ReadonlyMap<CallExpression, EntryMode>;
  readonly vars: readonly PrunableRequireVar[];
}

/**
 * Only single-declaration, never-reassigned `require` bindings can be folded
 * statically without risking divergence from dynamic control flow.
 */
function isImmutableSingleDeclaration(binding: Binding): boolean {
  return binding.declarations.length === 1 && binding.references.every((ref) => !ref.isWrite);
}

function getStaticPropertyKey(
  key: Node,
  computed: boolean,
  allowNumber = false,
): string | undefined {
  if (!computed && is.Identifier(key)) {
    return key.name;
  }
  if (is.StringLiteral(key)) {
    return key.value;
  }
  if (allowNumber && is.NumericLiteral(key)) {
    return String(key.value);
  }
  return undefined;
}

function findEnclosingDeclarator(
  file: SourceFile,
  node: CallExpression,
): VariableDeclarator | undefined {
  for (const ancestor of file.ancestors(node)) {
    if (ancestor === node || is.Wrapper(ancestor)) {
      continue;
    }
    return is.VariableDeclarator(ancestor) ? ancestor : undefined;
  }
  return undefined;
}

function registerRequireDeclarator(
  file: SourceFile,
  declarator: VariableDeclarator,
  mode: EntryMode,
  functions: Map<Binding, FunctionBinding>,
  namespaces: Map<Binding, EntryMode>,
  requireVarMap: Map<VariableDeclaration, ParsedRequireDeclarator[]>,
): void {
  const varDecl = file.parentOf(declarator);
  if (!is.VariableDeclaration(varDecl) || (varDecl.kind !== "const" && varDecl.kind !== "let")) {
    return;
  }

  const declaratorIndex = varDecl.declarations.indexOf(declarator);
  const declParent = file.parentOf(varDecl);
  const isPrunable = !is.ExportNamedDeclaration(declParent);

  const addPrunableDeclarator = (parsed: ParsedRequireDeclarator): void => {
    if (!isPrunable) {
      return;
    }
    const existing = requireVarMap.get(varDecl) ?? [];
    existing.push(parsed);
    requireVarMap.set(varDecl, existing);
  };

  if (is.Identifier(declarator.id)) {
    const binding = file.bindingOf(declarator.id);
    if (binding && isImmutableSingleDeclaration(binding)) {
      namespaces.set(binding, mode);
      addPrunableDeclarator({ kind: "identifier", index: declaratorIndex, binding });
    }
    return;
  }

  if (!is.ObjectPattern(declarator.id)) {
    return;
  }

  const { properties } = declarator.id;
  const hasRestElement = properties.some(is.RestElement);
  const boundProps = properties.flatMap((prop, index) => {
    if (!is.Property(prop) || !is.Identifier(prop.value)) {
      return [];
    }
    const propName = getStaticPropertyKey(prop.key, prop.computed);
    if (!propName || !isFunctionName(propName)) {
      return [];
    }
    const binding = file.bindingOf(prop.value);
    if (!binding || !isImmutableSingleDeclaration(binding)) {
      return [];
    }
    functions.set(binding, { name: propName, mode });
    return [{ index, binding }];
  });

  if (boundProps.length > 0) {
    addPrunableDeclarator({
      kind: "objectPattern",
      index: declaratorIndex,
      properties,
      hasRestElement,
      boundProps,
    });
  }
}

function collectRequireBindings(
  file: SourceFile,
  requireImports: readonly Import[],
): RequireBindings {
  const functions = new Map<Binding, FunctionBinding>();
  const namespaces = new Map<Binding, EntryMode>();
  const calls = new Map<CallExpression, EntryMode>();
  const requireVarMap = new Map<VariableDeclaration, ParsedRequireDeclarator[]>();

  for (const imp of requireImports) {
    if (!is.CallExpression(imp.node) || imp.node.optional || imp.node.arguments.length !== 1) {
      continue;
    }
    const mode = resolveEntryMode(imp.specifier);
    if (mode === undefined) {
      continue;
    }
    calls.set(imp.node, mode);
    const declarator = findEnclosingDeclarator(file, imp.node);
    if (declarator) {
      registerRequireDeclarator(file, declarator, mode, functions, namespaces, requireVarMap);
    }
  }

  const vars: PrunableRequireVar[] = Array.from(requireVarMap.entries(), ([decl, declarators]) => {
    const declParent = file.parentOf(decl);
    return {
      decl,
      removableStatement: is.oneOf(declParent, REMOVABLE_DECLARATION_PARENTS),
      declarators,
    };
  });

  return { functions, namespaces, calls, vars };
}

function resolveCallTarget(
  file: SourceFile,
  callee: Expression | Super,
  requireBindings: RequireBindings,
): FunctionBinding | undefined {
  if (is.Super(callee)) {
    return undefined;
  }

  const unwrapped = unwrap(callee);
  if (is.Identifier(unwrapped)) {
    const binding = file.bindingOf(unwrapped);
    if (!binding) {
      return undefined;
    }
    const imp = binding.import;
    if (
      imp &&
      !imp.typeOnly &&
      imp.kind === "named" &&
      binding.has(BindingFlags.ValueImport) &&
      imp.name !== null &&
      isFunctionName(imp.name)
    ) {
      const mode = resolveEntryMode(imp.specifier);
      if (mode !== undefined) {
        return { name: imp.name, mode };
      }
    }
    return requireBindings.functions.get(binding);
  }

  if (is.MemberExpression(unwrapped)) {
    if (unwrapped.optional || is.Super(unwrapped.object)) {
      return undefined;
    }
    const propName = getStaticPropertyKey(unwrapped.property, unwrapped.computed);
    if (!propName || !isFunctionName(propName)) {
      return undefined;
    }
    const obj = unwrap(unwrapped.object);
    if (is.Identifier(obj)) {
      const binding = file.bindingOf(obj);
      if (!binding) {
        return undefined;
      }
      const imp = binding.import;
      if (
        imp &&
        !imp.typeOnly &&
        (imp.kind === "namespace" || imp.kind === "importEquals") &&
        binding.has(BindingFlags.ValueImport)
      ) {
        const mode = resolveEntryMode(imp.specifier);
        if (mode !== undefined) {
          return { name: propName, mode };
        }
      }
      const mode = requireBindings.namespaces.get(binding);
      return mode !== undefined ? { name: propName, mode } : undefined;
    }
    if (is.CallExpression(obj)) {
      const mode = requireBindings.calls.get(obj);
      return mode !== undefined ? { name: propName, mode } : undefined;
    }
  }

  return undefined;
}

/**
 * Walk a static selector member expression inward to its parameter root,
 * omitting the parameter identifier itself (`value.user.name` becomes
 * `["user", "name"]`). Optional chaining and dynamic keys return `undefined`.
 */
function getMemberExpressionPath(expr: MemberExpression, paramName: string): string[] | undefined {
  if (expr.optional) {
    return undefined;
  }
  const property = getStaticPropertyKey(expr.property, expr.computed, true);
  if (property === undefined) {
    return undefined;
  }
  const object = unwrap(expr.object);
  if (is.Identifier(object)) {
    return object.name === paramName ? [property] : undefined;
  }
  if (is.MemberExpression(object)) {
    const parentPath = getMemberExpressionPath(object, paramName);
    return parentPath && [...parentPath, property];
  }
  return undefined;
}

/**
 * Accept the small selector language that the transform can prove safe:
 * `value => value.user.name`, or a non-empty comma sequence such as
 * `value => (value.first, value.last)`. Every expression must start at the
 * first arrow parameter and have a fully static path; otherwise the whole call
 * stays in place rather than producing a partial result.
 */
function getSelectorPaths(selector: Expression): string[][] | undefined {
  const fn = unwrap(selector);
  if (!is.ArrowFunctionExpression(fn) || fn.async) {
    return undefined;
  }

  const [parameter] = fn.params;
  if (!is.Identifier(parameter) || is.BlockStatement(fn.body)) {
    return undefined;
  }

  const body = unwrap(fn.body);
  const memberExpressions = is.MemberExpression(body)
    ? [body]
    : is.SequenceExpression(body) && body.expressions.length > 0
      ? body.expressions.map(unwrap)
      : undefined;
  if (!memberExpressions?.every(is.MemberExpression)) {
    return undefined;
  }

  const paths = memberExpressions.map((expr) => getMemberExpressionPath(expr, parameter.name));
  return paths.every((path): path is string[] => path !== undefined) ? paths : undefined;
}

export interface TransformOutput {
  readonly code: string;
  readonly map: SourceMap;
}

/**
 * Parse and analyze the module once, then replace recognized compile-time API
 * calls in-place with JSON literals and emit an accurate V3 source map.
 * Parser diagnostics are surfaced as syntax errors so invalid source is never
 * silently skipped, and untouched modules return `null`.
 */
export function transform(code: string, id = "source.ts"): TransformOutput | null {
  const cleanId = stripQueryAndHash(id);
  const file = parse(code, { path: cleanId, analyze: true, tokens: true });
  const diagnostic = file.diagnostics.find(({ severity }) => severity === "error");
  if (diagnostic) {
    throw new SyntaxError(diagnostic.message);
  }

  const targetImports = file.imports.filter(
    (imp) =>
      !imp.typeOnly &&
      (imp.kind === "named" ||
        imp.kind === "namespace" ||
        imp.kind === "importEquals" ||
        imp.kind === "require") &&
      resolveEntryMode(imp.specifier) !== undefined,
  );
  if (targetImports.length === 0) {
    return null;
  }

  const requireBindings = collectRequireBindings(
    file,
    targetImports.filter((imp) => imp.kind === "require"),
  );

  const s = new MagicString(code);
  const foldedSpans: Span[] = [];

  walk(file.program, {
    CallExpression(node, context) {
      if (node.optional) {
        return;
      }

      const target = resolveCallTarget(file, node.callee, requireBindings);
      if (!target) {
        return;
      }

      // A leading spread shifts argument positions at runtime and can throw
      // during iteration, so skip any call with a spread in the first two args.
      if (node.arguments.slice(0, 2).some(is.SpreadElement)) {
        return;
      }

      // The APIs support both `api(selector)` and `api(object, selector)`;
      // only the selector carries the property path to fold.
      const selector = node.arguments[1] ?? node.arguments[0];
      if (!selector || is.SpreadElement(selector)) {
        return;
      }

      const paths = getSelectorPaths(selector);
      if (paths) {
        const properties = projectSelectorPaths(target.name, target.mode, paths);
        // The proxy call is compile-time only: replace the complete call, not
        // just its selector, with the literal value it represents.
        s.overwrite(node.start, node.end, JSON.stringify(properties));
        foldedSpans.push({ start: node.start, end: node.end });
        context.skip();
      }
    },
  });

  if (foldedSpans.length === 0) {
    return null;
  }

  const edits = planPruningEdits(
    file,
    targetImports,
    requireBindings.vars,
    [...requireBindings.functions.keys(), ...requireBindings.namespaces.keys()],
    foldedSpans,
  );
  for (const edit of edits) {
    if (edit.replacement.length > 0) {
      s.overwrite(edit.start, edit.end, edit.replacement);
    } else {
      s.remove(edit.start, edit.end);
    }
  }

  return {
    code: s.toString(),
    map: s.generateMap({
      source: cleanId,
      hires: true,
      includeContent: true,
    }),
  };
}
