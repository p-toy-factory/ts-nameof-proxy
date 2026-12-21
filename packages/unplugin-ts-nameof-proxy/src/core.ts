import {
  type Binding,
  type CallExpression,
  type Expression,
  type ImportDeclaration,
  type ImportDefaultSpecifier,
  langFromPath,
  type MemberExpression,
  type Node,
  type ParenthesizedExpression,
  type Program,
  type PropertyKey,
  parseSync,
  type Semantic,
  sourceTypeFromPath,
  type TSAsExpression,
  type TSInstantiationExpression,
  type TSNonNullExpression,
  type TSSatisfiesExpression,
  type TSTypeAssertion,
  type VariableDeclaration,
  type VariableDeclarator,
} from "@swc-next/parser";
import { type WalkHooks, walk } from "@swc-next/walker";
import MagicString, { type SourceMap } from "magic-string";

import {
  type ParsedRequireDeclarator,
  type PrunableBindings,
  type PrunableImport,
  type PrunableImportEquals,
  type PrunableImportNamed,
  type PrunableImportNamespace,
  type PrunableRequireVar,
  planPruningEdits,
  type Span,
} from "./prune";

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

const REMOVABLE_DECLARATION_PARENTS: ReadonlySet<string> = new Set([
  "Program",
  "BlockStatement",
  "SwitchCase",
  "StaticBlock",
  "TSModuleBlock",
]);

const WRAPPER_NODE_TYPES: ReadonlySet<string> = new Set([
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
  "TSInstantiationExpression",
]);

type WrapperExpression =
  | ParenthesizedExpression
  | TSAsExpression
  | TSSatisfiesExpression
  | TSNonNullExpression
  | TSTypeAssertion
  | TSInstantiationExpression;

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

function toPathString(path: readonly string[], mode: EntryMode): string {
  const segments = mode === "strict" ? path.map(escapeStrictSegment) : path;
  return `['${segments.join("']['")}']`;
}

function isFunctionName(name: string): name is FunctionName {
  return FUNCTION_NAMES.has(name);
}

function isWrapperNode(node: Node): node is WrapperExpression {
  return WRAPPER_NODE_TYPES.has(node.type);
}

function unwrapExpression(expr: Expression): Expression {
  let current = expr;
  while (isWrapperNode(current)) {
    current = current.expression;
  }
  return current;
}

type PropertyPath = readonly [string, ...string[]];
type SelectorPaths = readonly [PropertyPath, ...PropertyPath[]];
type FoldedValue = string | readonly string[] | readonly PropertyPath[];

/**
 * Project the property paths collected from a selector into the value each
 * compile-time API would return. For example, `[["user", "name"]]` becomes
 * `"name"` for `nameOf`, `["user", "name"]` for `pathOf`, and
 * `"['user']['name']"` for `pathStringOf`.
 */
function projectSelectorPaths(
  name: FunctionName,
  mode: EntryMode,
  paths: SelectorPaths,
): FoldedValue {
  const [firstPath] = paths;
  switch (name) {
    case "nameOf":
      return firstPath[firstPath.length - 1] ?? firstPath[0];
    case "namesOf":
      return paths.map((path) => path[path.length - 1] ?? path[0]);
    case "pathOf":
      return firstPath;
    case "pathsOf":
      return paths;
    case "pathStringOf":
      return toPathString(firstPath, mode);
    case "pathStringsOf":
      return paths.map((path) => toPathString(path, mode));
  }
}

interface FunctionBinding {
  readonly name: FunctionName;
  readonly mode: EntryMode;
}

interface CallTargets {
  readonly functions: ReadonlyMap<Binding, FunctionBinding>;
  readonly namespaces: ReadonlyMap<Binding, EntryMode>;
  readonly requireCalls: ReadonlyMap<CallExpression, EntryMode>;
}

interface CollectedBindings {
  readonly targets: CallTargets;
  readonly prunable: PrunableBindings;
}

interface CollectedImport {
  readonly functions: readonly (readonly [Binding, FunctionBinding])[];
  readonly namespace?: readonly [Binding, EntryMode];
  readonly prunable: PrunableImport;
}

/**
 * Only single-declaration, never-reassigned `require` bindings can be folded
 * statically without risking divergence from dynamic control flow.
 */
function isImmutableSingleDeclaration(binding: Binding): boolean {
  return binding.declarations.length === 1 && binding.references.every((ref) => !ref.isWrite);
}

function getStaticPropertyKey(
  key: PropertyKey,
  computed: boolean,
  allowNumber = false,
): string | undefined {
  if (!computed && key.type === "Identifier") {
    return key.name;
  }
  if (key.type === "Literal" && typeof key.value === "string") {
    return key.value;
  }
  if (allowNumber && key.type === "Literal" && typeof key.value === "number") {
    return String(key.value);
  }
  return undefined;
}

function findEnclosingRequireDeclarator(
  ancestors: readonly Node[],
  callNode: CallExpression,
):
  | {
      readonly declarator: VariableDeclarator;
      readonly varDecl: VariableDeclaration;
      readonly declParent: Node | undefined;
    }
  | undefined {
  for (let index = ancestors.length - 1; index >= 0; index -= 1) {
    const ancestor = ancestors[index]!;
    if (isWrapperNode(ancestor)) {
      continue;
    }
    if (
      ancestor.type !== "VariableDeclarator" ||
      ancestor.init === null ||
      unwrapExpression(ancestor.init) !== callNode
    ) {
      return undefined;
    }
    const varDecl = index >= 1 ? ancestors[index - 1] : undefined;
    if (varDecl?.type !== "VariableDeclaration") {
      return undefined;
    }
    return {
      declarator: ancestor,
      varDecl,
      declParent: index >= 2 ? ancestors[index - 2] : undefined,
    };
  }
  return undefined;
}

function registerRequireDeclarator(
  semantic: Semantic,
  declarator: VariableDeclarator,
  varDecl: VariableDeclaration,
  declParent: Node | undefined,
  mode: EntryMode,
  functions: Map<Binding, FunctionBinding>,
  namespaces: Map<Binding, EntryMode>,
  requireVarMap: Map<
    VariableDeclaration,
    { readonly removableStatement: boolean; readonly declarators: ParsedRequireDeclarator[] }
  >,
): void {
  if (varDecl.kind !== "const" && varDecl.kind !== "let") {
    return;
  }

  const declaratorIndex = varDecl.declarations.indexOf(declarator);
  const isPrunable = declParent?.type !== "ExportNamedDeclaration";

  const addPrunableDeclarator = (parsed: ParsedRequireDeclarator): void => {
    if (!isPrunable) {
      return;
    }
    requireVarMap
      .getOrInsertComputed(varDecl, () => ({
        removableStatement:
          declParent !== undefined && REMOVABLE_DECLARATION_PARENTS.has(declParent.type),
        declarators: [],
      }))
      .declarators.push(parsed);
  };

  if (declarator.id.type === "Identifier") {
    const binding = semantic.bindingOf(declarator.id);
    if (binding && isImmutableSingleDeclaration(binding)) {
      namespaces.set(binding, mode);
      addPrunableDeclarator({ kind: "identifier", index: declaratorIndex, binding });
    }
    return;
  }

  if (declarator.id.type !== "ObjectPattern") {
    return;
  }

  const { properties } = declarator.id;
  const hasRestElement = properties.some((prop) => prop.type === "RestElement");
  const resolvedProps = properties
    .entries()
    .map(([index, prop]) => {
      if (prop.type !== "Property" || prop.value.type !== "Identifier") {
        return undefined;
      }
      const propName = getStaticPropertyKey(prop.key, prop.computed);
      if (!propName || !isFunctionName(propName)) {
        return undefined;
      }
      const binding = semantic.bindingOf(prop.value);
      if (!binding || !isImmutableSingleDeclaration(binding)) {
        return undefined;
      }
      return { index, binding, name: propName };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined)
    .toArray();

  if (resolvedProps.length > 0) {
    resolvedProps.forEach(({ binding, name }) => {
      functions.set(binding, { name, mode });
    });
    addPrunableDeclarator({
      kind: "objectPattern",
      index: declaratorIndex,
      properties,
      hasRestElement,
      boundProps: resolvedProps.map(({ index, binding }) => ({ index, binding })),
    });
  }
}

function hasAmbientModuleAncestor(ancestors: readonly Node[]): boolean {
  return ancestors.some((node) => node.type === "TSModuleDeclaration" && node.declare);
}

function collectImportDeclaration(
  decl: ImportDeclaration,
  semantic: Semantic,
): CollectedImport | undefined {
  if (decl.importKind === "type") {
    return undefined;
  }
  const mode = resolveEntryMode(decl.source.value);
  if (mode === undefined) {
    return undefined;
  }

  let defaultSpec: ImportDefaultSpecifier | undefined;
  let namespaceSpec: PrunableImportNamespace | undefined;
  let namespace: readonly [Binding, EntryMode] | undefined;
  const namedSpecs: PrunableImportNamed[] = [];
  const functions: (readonly [Binding, FunctionBinding])[] = [];
  let hasValueSpecifier = false;

  for (const spec of decl.specifiers) {
    if (spec.type === "ImportDefaultSpecifier") {
      defaultSpec = spec;
      continue;
    }
    if (spec.type === "ImportNamespaceSpecifier") {
      const binding = semantic.bindingOf(spec.local);
      if (binding?.isValue) {
        hasValueSpecifier = true;
        namespaceSpec = { spec, binding };
        namespace = [binding, mode];
      } else {
        namespaceSpec = { spec };
      }
      continue;
    }
    if (spec.importKind === "type") {
      namedSpecs.push({ spec });
      continue;
    }
    const binding = semantic.bindingOf(spec.local);
    if (!binding?.isValue) {
      namedSpecs.push({ spec });
      continue;
    }
    hasValueSpecifier = true;
    namedSpecs.push({ spec, binding });
    const importedName =
      spec.imported.type === "Identifier" ? spec.imported.name : spec.imported.value;
    if (isFunctionName(importedName)) {
      functions.push([binding, { name: importedName, mode }]);
    }
  }

  if (!hasValueSpecifier) {
    return undefined;
  }

  return {
    functions,
    namespace,
    prunable: {
      decl,
      defaultSpec,
      namespaceSpec,
      namedSpecs,
    },
  };
}

function collectModuleBindings(
  program: Program,
  semantic: Semantic,
  hasRequire: boolean,
): CollectedBindings {
  const functions = new Map<Binding, FunctionBinding>();
  const namespaces = new Map<Binding, EntryMode>();
  const requireCalls = new Map<CallExpression, EntryMode>();
  const imports: PrunableImport[] = [];
  const importEquals: PrunableImportEquals[] = [];
  const requireVarMap = new Map<
    VariableDeclaration,
    { readonly removableStatement: boolean; readonly declarators: ParsedRequireDeclarator[] }
  >();

  // Runtime ESM imports are top-level only; scanning program.body keeps
  // ambient `declare module` imports untouched regardless of `hasRequire`.
  program.body
    .values()
    .filter((stmt): stmt is ImportDeclaration => stmt.type === "ImportDeclaration")
    .map((stmt) => collectImportDeclaration(stmt, semantic))
    .filter((entry): entry is CollectedImport => entry !== undefined)
    .forEach((entry) => {
      entry.functions.forEach(([binding, target]) => {
        functions.set(binding, target);
      });
      if (entry.namespace) {
        namespaces.set(entry.namespace[0], entry.namespace[1]);
      }
      imports.push(entry.prunable);
    });

  if (hasRequire) {
    const hooks: WalkHooks<undefined, Node> = {
      TSImportEqualsDeclaration(decl, ctx) {
        if (
          decl.importKind === "type" ||
          decl.moduleReference.type !== "TSExternalModuleReference" ||
          hasAmbientModuleAncestor(ctx.ancestors())
        ) {
          return;
        }
        const mode = resolveEntryMode(decl.moduleReference.expression.value);
        if (mode === undefined) {
          return;
        }
        const binding = semantic.bindingOf(decl.id);
        if (!binding?.isValue) {
          return;
        }
        namespaces.set(binding, mode);
        if (ctx.parent?.type !== "ExportNamedDeclaration") {
          importEquals.push({ decl, binding });
        }
      },

      CallExpression(node, ctx) {
        if (node.optional || node.arguments.length !== 1) {
          return;
        }
        if (
          node.callee.type !== "Identifier" ||
          node.callee.name !== "require" ||
          semantic.bindingOf(node.callee) !== null
        ) {
          return;
        }
        const [arg] = node.arguments;
        if (arg?.type !== "Literal" || typeof arg.value !== "string") {
          return;
        }
        const mode = resolveEntryMode(arg.value);
        if (mode === undefined) {
          return;
        }
        requireCalls.set(node, mode);

        const enclosing = findEnclosingRequireDeclarator(ctx.ancestors(), node);
        if (enclosing) {
          registerRequireDeclarator(
            semantic,
            enclosing.declarator,
            enclosing.varDecl,
            enclosing.declParent,
            mode,
            functions,
            namespaces,
            requireVarMap,
          );
        }
      },
    };

    walk<Program, undefined, Node>(program, hooks);
  }

  const requireVars: PrunableRequireVar[] = requireVarMap
    .entries()
    .map(([decl, { removableStatement, declarators }]) => ({
      decl,
      removableStatement,
      declarators,
    }))
    .toArray();

  return {
    targets: {
      functions,
      namespaces,
      requireCalls,
    },
    prunable: {
      imports,
      importEquals,
      requireVars,
    },
  };
}

function resolveCallTarget(
  semantic: Semantic,
  callee: Expression,
  targets: CallTargets,
): FunctionBinding | undefined {
  const unwrapped = unwrapExpression(callee);
  if (unwrapped.type === "Identifier") {
    const binding = semantic.bindingOf(unwrapped);
    return binding ? targets.functions.get(binding) : undefined;
  }

  if (unwrapped.type === "MemberExpression") {
    if (unwrapped.optional) {
      return undefined;
    }
    const propName = getStaticPropertyKey(unwrapped.property, unwrapped.computed);
    if (!propName || !isFunctionName(propName)) {
      return undefined;
    }
    const obj = unwrapExpression(unwrapped.object);
    if (obj.type === "Identifier") {
      const binding = semantic.bindingOf(obj);
      if (!binding) {
        return undefined;
      }
      const mode = targets.namespaces.get(binding);
      return mode !== undefined ? { name: propName, mode } : undefined;
    }
    if (obj.type === "CallExpression") {
      const mode = targets.requireCalls.get(obj);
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
function getMemberExpressionPath(
  expr: MemberExpression,
  paramName: string,
): PropertyPath | undefined {
  if (expr.optional) {
    return undefined;
  }
  const property = getStaticPropertyKey(expr.property, expr.computed, true);
  if (property === undefined) {
    return undefined;
  }
  const object = unwrapExpression(expr.object);
  if (object.type === "Identifier") {
    return object.name === paramName ? [property] : undefined;
  }
  if (object.type === "MemberExpression") {
    const parentPath = getMemberExpressionPath(object, paramName);
    return parentPath && [...parentPath, property];
  }
  return undefined;
}

/**
 * Accept the small selector language that the transform can prove safe:
 * `value => value.user.name`, or a non-empty comma sequence such as
 * `value => (value.first, value.last)`. Every expression must start at the
 * sole arrow parameter and have a fully static path; otherwise the whole call
 * stays in place rather than producing a partial result.
 */
function getSelectorPaths(selector: Expression): SelectorPaths | undefined {
  const fn = unwrapExpression(selector);
  if (fn.type !== "ArrowFunctionExpression" || fn.async || fn.params.length !== 1) {
    return undefined;
  }

  const [parameter] = fn.params;
  if (parameter?.type !== "Identifier" || fn.body.type === "BlockStatement") {
    return undefined;
  }

  const body = unwrapExpression(fn.body);
  if (body.type === "MemberExpression") {
    const path = getMemberExpressionPath(body, parameter.name);
    return path ? [path] : undefined;
  }
  if (body.type !== "SequenceExpression" || body.expressions.length === 0) {
    return undefined;
  }

  const paths = body.expressions
    .values()
    .map(unwrapExpression)
    .filter((expr): expr is MemberExpression => expr.type === "MemberExpression")
    .map((expr) => getMemberExpressionPath(expr, parameter.name))
    .filter((path): path is PropertyPath => path !== undefined)
    .toArray();
  if (paths.length !== body.expressions.length) {
    return undefined;
  }

  const [firstPath, ...restPaths] = paths;
  return firstPath ? [firstPath, ...restPaths] : undefined;
}

export interface TransformOutput {
  readonly code: string;
  readonly map: SourceMap;
}

/**
 * Parse and analyze the module once, then replace recognized compile-time API
 * calls in-place with JSON literals and emit an accurate V3 source map.
 * Parser diagnostics throw as `SyntaxError` so invalid source is never
 * silently skipped, and untouched modules return `null`.
 */
export function transform(code: string, id = "source.ts"): TransformOutput | null {
  const cleanId = stripQueryAndHash(id);
  const normalizedId = cleanId.toLowerCase();
  const { program, comments, semantic } = parseSync(code, {
    lang: langFromPath(normalizedId),
    sourceType: sourceTypeFromPath(normalizedId),
    semantic: true,
    comments: "all",
  });

  const collected = collectModuleBindings(program, semantic, code.includes("require"));
  if (
    collected.targets.functions.size === 0 &&
    collected.targets.namespaces.size === 0 &&
    collected.targets.requireCalls.size === 0
  ) {
    return null;
  }

  const s = new MagicString(code);
  const foldedSpans: Span[] = [];

  walk<Program, undefined, Node>(program, {
    CallExpression(node, context) {
      if (node.optional) {
        return;
      }

      const target = resolveCallTarget(semantic, node.callee, collected.targets);
      if (!target) {
        return;
      }

      // Only 1-arg `api(selector)` and 2-arg `api(object, selector)` forms are
      // foldable; extra args or spreads can carry side effects or throw at runtime.
      const [firstArg, secondArg] = node.arguments;
      if (
        node.arguments.length === 0 ||
        node.arguments.length > 2 ||
        !firstArg ||
        firstArg.type === "SpreadElement" ||
        secondArg?.type === "SpreadElement"
      ) {
        return;
      }

      const selector = secondArg ?? firstArg;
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

  planPruningEdits(
    { code, comments, contentStart: program.hashbang?.end ?? 0 },
    collected.prunable,
    foldedSpans,
  ).forEach((edit) => {
    if (edit.replacement.length > 0) {
      s.overwrite(edit.start, edit.end, edit.replacement);
    } else {
      s.remove(edit.start, edit.end);
    }
  });

  return {
    code: s.toString(),
    map: s.generateMap({
      source: cleanId,
      hires: true,
      includeContent: true,
    }),
  };
}
