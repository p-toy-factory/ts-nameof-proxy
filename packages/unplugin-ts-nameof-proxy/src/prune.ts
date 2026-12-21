import type {
  Binding,
  BindingProperty,
  BindingRestElement,
  Comment,
  ImportDeclaration,
  ImportDefaultSpecifier,
  ImportNamespaceSpecifier,
  ImportSpecifier,
  TSImportEqualsDeclaration,
  VariableDeclaration,
} from "@swc-next/parser";

export interface Span {
  readonly start: number;
  readonly end: number;
}

export interface SourceContext {
  readonly code: string;
  readonly comments: readonly Comment[];
  readonly contentStart: number;
}

export interface PrunableImportNamespace {
  readonly spec: ImportNamespaceSpecifier;
  readonly binding?: Binding;
}

export interface PrunableImportNamed {
  readonly spec: ImportSpecifier;
  readonly binding?: Binding;
}

export interface PrunableImport {
  readonly decl: ImportDeclaration;
  readonly defaultSpec?: ImportDefaultSpecifier;
  readonly namespaceSpec?: PrunableImportNamespace;
  readonly namedSpecs: readonly PrunableImportNamed[];
}

export interface PrunableImportEquals {
  readonly decl: TSImportEqualsDeclaration;
  readonly binding: Binding;
}

export interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

export interface BoundObjectProperty {
  readonly index: number;
  readonly binding: Binding;
}

export type ParsedRequireDeclarator =
  | {
      readonly kind: "identifier";
      readonly index: number;
      readonly binding: Binding;
    }
  | {
      readonly kind: "objectPattern";
      readonly index: number;
      readonly properties: readonly (BindingProperty | BindingRestElement)[];
      readonly hasRestElement: boolean;
      readonly boundProps: readonly BoundObjectProperty[];
    };

export interface PrunableRequireVar {
  readonly decl: VariableDeclaration;
  readonly removableStatement: boolean;
  readonly declarators: readonly ParsedRequireDeclarator[];
}

export interface PrunableBindings {
  readonly imports: readonly PrunableImport[];
  readonly importEquals: readonly PrunableImportEquals[];
  readonly requireVars: readonly PrunableRequireVar[];
}

interface PreparedSource extends SourceContext {
  readonly commentByStart: ReadonlyMap<number, Comment>;
  readonly commentByEnd: ReadonlyMap<number, Comment>;
}

interface PrunePlan {
  readonly statement?: Span;
  readonly edits: Iterable<TextEdit>;
}

const EMPTY_COMMENT_MAP: ReadonlyMap<number, Comment> = new Map();
const ASI_SAFE_PREV_CHARS: ReadonlySet<string> = new Set([";", "{", ":"]);
const IDENT_OR_DIGIT_END = /[\p{ID_Continue}$]$/u;
const IDENT_OR_DIGIT_START = /^(?:[\p{ID_Continue}$]|\\u)/u;
const HEX_DIGIT = /^[0-9a-fA-F]$/;

function prepareSource(source: SourceContext): PreparedSource {
  if (source.comments.length === 0) {
    return {
      ...source,
      commentByStart: EMPTY_COMMENT_MAP,
      commentByEnd: EMPTY_COMMENT_MAP,
    };
  }
  const commentByStart = new Map<number, Comment>();
  const commentByEnd = new Map<number, Comment>();
  source.comments.forEach((comment) => {
    commentByStart.set(comment.start, comment);
    commentByEnd.set(comment.end, comment);
  });
  return {
    ...source,
    commentByStart,
    commentByEnd,
  };
}

function endsWithIdentifierToken(code: string, end: number): boolean {
  if (IDENT_OR_DIGIT_END.test(code.slice(Math.max(0, end - 2), end))) {
    return true;
  }
  if (code[end - 1] !== "}") {
    return false;
  }
  let cursor = end - 2;
  while (cursor >= 0 && HEX_DIGIT.test(code[cursor]!)) {
    cursor -= 1;
  }
  return cursor < end - 2 && cursor >= 2 && code.slice(cursor - 2, cursor + 1) === "\\u{";
}

function startsWithIdentifierToken(code: string, start: number): boolean {
  return IDENT_OR_DIGIT_START.test(code.slice(start, start + 2));
}

function skipTriviaForward(source: PreparedSource, index: number): number {
  const { code, commentByStart } = source;
  let cursor = index;
  while (cursor < code.length) {
    if (/\s/.test(code[cursor]!)) {
      cursor += 1;
      continue;
    }
    const comment = commentByStart.get(cursor);
    if (comment) {
      cursor = comment.end;
      continue;
    }
    break;
  }
  return cursor;
}

function skipTriviaBackward(source: PreparedSource, index: number): number {
  const { code, commentByEnd } = source;
  let cursor = index;
  while (cursor > 0) {
    if (/\s/.test(code[cursor - 1]!)) {
      cursor -= 1;
      continue;
    }
    const comment = commentByEnd.get(cursor);
    if (comment) {
      cursor = comment.start;
      continue;
    }
    break;
  }
  return cursor;
}

function isAsiContinuationStart(code: string, index: number): boolean {
  const char = code[index];
  if (char === "[" || char === "(" || char === "<" || char === "/" || char === "`") {
    return true;
  }
  if (char === "+") {
    return code[index + 1] !== "+";
  }
  if (char === "-") {
    return code[index + 1] !== "-";
  }
  return false;
}

function isInsideSpan(node: Span, spans: readonly Span[]): boolean {
  return spans.some((span) => node.start >= span.start && node.end <= span.end);
}

function collectUnusedBindings(
  bindings: IteratorObject<Binding>,
  foldedSpans: readonly Span[],
): ReadonlySet<Binding> {
  return new Set(
    bindings.filter(
      (binding) =>
        binding.references.length > 0 &&
        binding.references.every(
          (ref) => ref.node !== undefined && isInsideSpan(ref.node, foldedSpans),
        ),
    ),
  );
}

function createRemovalEdit(source: PreparedSource, start: number, end: number): TextEdit {
  const { code } = source;
  const mergesTokens =
    start > 0 &&
    end < code.length &&
    skipTriviaBackward(source, start) === start &&
    skipTriviaForward(source, end) === end &&
    endsWithIdentifierToken(code, start) &&
    startsWithIdentifierToken(code, end);

  return {
    start,
    end,
    replacement: mergesTokens ? " " : "",
  };
}

function skipHorizontalSpaces(code: string, index: number): number {
  let cursor = index;
  while (code[cursor] === " " || code[cursor] === "\t") {
    cursor += 1;
  }
  return cursor;
}

function hasCommentInRange(comments: readonly Comment[], start: number, end: number): boolean {
  return comments.some((comment) => comment.start >= start && comment.end <= end);
}

function getFullLineRemovalSpan(
  source: PreparedSource,
  start: number,
  end: number,
): Span | undefined {
  const { code, commentByStart } = source;
  let lineStart = start;
  while (lineStart > 0 && (code[lineStart - 1] === " " || code[lineStart - 1] === "\t")) {
    lineStart -= 1;
  }
  const isLineStart = lineStart === 0 || code[lineStart - 1] === "\n";
  if (!isLineStart) {
    return undefined;
  }

  let cursor = end;
  while (cursor < code.length) {
    cursor = skipHorizontalSpaces(code, cursor);
    const comment = commentByStart.get(cursor);
    if (comment) {
      const commentText = code.slice(comment.start, comment.end);
      if (!commentText.includes("\n") && !commentText.includes("\r")) {
        cursor = comment.end;
        continue;
      }
    }
    break;
  }

  if (code[cursor] === "\n") {
    return { start: lineStart, end: cursor + 1 };
  }
  if (code.slice(cursor, cursor + 2) === "\r\n") {
    return { start: lineStart, end: cursor + 2 };
  }
  return undefined;
}

function* groupContiguousIndices(
  length: number,
  indices: ReadonlySet<number>,
): Generator<readonly [number, number]> {
  let index = 0;
  while (index < length) {
    if (!indices.has(index)) {
      index += 1;
      continue;
    }
    const start = index;
    while (index + 1 < length && indices.has(index + 1)) {
      index += 1;
    }
    yield [start, index];
    index += 1;
  }
}

function* planCommaListRemovals(
  source: PreparedSource,
  items: readonly Span[],
  removedIndices: ReadonlySet<number>,
): Generator<TextEdit> {
  if (removedIndices.size === 0) {
    return;
  }

  const { code, comments } = source;

  for (const [startIdx, endIdx] of groupContiguousIndices(items.length, removedIndices)) {
    const startItem = items[startIdx]!;
    const endItem = items[endIdx]!;

    if (endIdx < items.length - 1) {
      const commaPos = skipTriviaForward(source, endItem.end);
      if (code[commaPos] !== ",") {
        continue;
      }
      const commaEnd = commaPos + 1;
      const fullLine = getFullLineRemovalSpan(source, startItem.start, commaEnd);
      if (fullLine) {
        yield { start: fullLine.start, end: fullLine.end, replacement: "" };
      } else {
        yield createRemovalEdit(source, startItem.start, skipHorizontalSpaces(code, commaEnd));
      }
      continue;
    }

    if (startIdx === 0) {
      continue;
    }

    const prevItem = items[startIdx - 1]!;
    const afterPos = skipTriviaForward(source, endItem.end);
    const commaBefore = skipTriviaForward(source, prevItem.end);
    const hasCommaBefore = code[commaBefore] === ",";

    if (code[afterPos] === ",") {
      const trailingCommaEnd = afterPos + 1;
      const fullLine = getFullLineRemovalSpan(source, startItem.start, trailingCommaEnd);
      if (fullLine) {
        yield { start: fullLine.start, end: fullLine.end, replacement: "" };
      } else {
        const canTrimLeadingHorizontalSpaces =
          hasCommaBefore && /^[ \t]*$/.test(code.slice(commaBefore + 1, startItem.start));
        const removeStart = canTrimLeadingHorizontalSpaces ? commaBefore + 1 : startItem.start;
        yield createRemovalEdit(source, removeStart, trailingCommaEnd);
      }
      continue;
    }

    if (!hasCommaBefore) {
      continue;
    }

    const fullLine = getFullLineRemovalSpan(source, startItem.start, endItem.end);
    if (fullLine) {
      yield { start: commaBefore, end: commaBefore + 1, replacement: "" };
      yield { start: fullLine.start, end: fullLine.end, replacement: "" };
      continue;
    }

    if (!hasCommentInRange(comments, commaBefore + 1, startItem.start)) {
      yield createRemovalEdit(source, commaBefore, endItem.end);
      continue;
    }

    yield { start: commaBefore, end: commaBefore + 1, replacement: "" };
    yield createRemovalEdit(source, startItem.start, endItem.end);
  }
}

function findNamedImportCloseBrace(
  source: PreparedSource,
  lastNamedEnd: number,
): number | undefined {
  let cursor = skipTriviaForward(source, lastNamedEnd);
  if (source.code[cursor] === ",") {
    cursor = skipTriviaForward(source, cursor + 1);
  }
  return source.code[cursor] === "}" ? cursor + 1 : undefined;
}

function planImportPrune(
  source: PreparedSource,
  entry: PrunableImport,
  unusedBindings: ReadonlySet<Binding>,
  foldedSpans: readonly Span[],
): PrunePlan {
  if (isInsideSpan(entry.decl, foldedSpans)) {
    return { edits: [] };
  }

  const namespaceBinding = entry.namespaceSpec?.binding;
  const keepNamespace =
    entry.namespaceSpec !== undefined &&
    !(namespaceBinding && unusedBindings.has(namespaceBinding));

  const removedNamedIndices = new Set(
    entry.namedSpecs
      .entries()
      .filter(([, named]) => named.binding !== undefined && unusedBindings.has(named.binding))
      .map(([index]) => index),
  );
  const remainingNamedCount = entry.namedSpecs.length - removedNamedIndices.size;

  if (!entry.defaultSpec && !keepNamespace && remainingNamedCount === 0) {
    return { statement: entry.decl, edits: [] };
  }

  if (entry.defaultSpec && !keepNamespace && remainingNamedCount === 0) {
    if (entry.namespaceSpec) {
      return {
        edits: [createRemovalEdit(source, entry.defaultSpec.end, entry.namespaceSpec.spec.end)],
      };
    }
    const lastNamed = entry.namedSpecs[entry.namedSpecs.length - 1]?.spec;
    const closeBraceEnd = lastNamed ? findNamedImportCloseBrace(source, lastNamed.end) : undefined;
    return {
      edits:
        closeBraceEnd !== undefined
          ? [createRemovalEdit(source, entry.defaultSpec.end, closeBraceEnd)]
          : [],
    };
  }

  if (remainingNamedCount > 0 && removedNamedIndices.size > 0) {
    return {
      edits: planCommaListRemovals(
        source,
        entry.namedSpecs.map((named) => named.spec),
        removedNamedIndices,
      ),
    };
  }

  return { edits: [] };
}

function isDeclaratorCompletelyUnused(
  parsed: ParsedRequireDeclarator,
  unusedBindings: ReadonlySet<Binding>,
): boolean {
  if (parsed.kind === "identifier") {
    return unusedBindings.has(parsed.binding);
  }
  return (
    !parsed.hasRestElement &&
    parsed.properties.length > 0 &&
    parsed.boundProps.length === parsed.properties.length &&
    parsed.boundProps.every(({ binding }) => unusedBindings.has(binding))
  );
}

function planRequireVarPrune(
  source: PreparedSource,
  requireVar: PrunableRequireVar,
  unusedBindings: ReadonlySet<Binding>,
  foldedSpans: readonly Span[],
): PrunePlan {
  if (isInsideSpan(requireVar.decl, foldedSpans)) {
    return { edits: [] };
  }

  const removedDeclIndices = new Set(
    requireVar.declarators
      .values()
      .filter((parsed) => isDeclaratorCompletelyUnused(parsed, unusedBindings))
      .map((parsed) => parsed.index),
  );

  if (removedDeclIndices.size === requireVar.decl.declarations.length) {
    return requireVar.removableStatement
      ? { statement: requireVar.decl, edits: [] }
      : { edits: [] };
  }

  const declEdits = planCommaListRemovals(source, requireVar.decl.declarations, removedDeclIndices);

  const partialPatternEdits = requireVar.declarators
    .values()
    .filter(
      (parsed): parsed is Extract<ParsedRequireDeclarator, { kind: "objectPattern" }> =>
        parsed.kind === "objectPattern" &&
        !parsed.hasRestElement &&
        !removedDeclIndices.has(parsed.index),
    )
    .flatMap((parsed) => {
      const removedPropIndices = new Set(
        parsed.boundProps
          .values()
          .filter(({ binding }) => unusedBindings.has(binding))
          .map(({ index }) => index),
      );
      return planCommaListRemovals(source, parsed.properties, removedPropIndices);
    });

  return { edits: Iterator.concat(declEdits, partialPatternEdits) };
}

function* groupAdjacentStatements(
  source: PreparedSource,
  sorted: readonly Span[],
): Generator<readonly [Span, ...Span[]]> {
  let current: [Span, ...Span[]] | undefined;
  let lastEnd = 0;

  for (const stmt of sorted) {
    if (current && skipTriviaForward(source, lastEnd) === stmt.start) {
      current.push(stmt);
    } else {
      if (current) {
        yield current;
      }
      current = [stmt];
    }
    lastEnd = stmt.end;
  }

  if (current) {
    yield current;
  }
}

function* finalizeStatementRemovals(
  source: PreparedSource,
  statements: IteratorObject<Span>,
): Generator<TextEdit> {
  const sorted = statements.toArray();
  if (sorted.length === 0) {
    return;
  }

  const { code } = source;
  sorted.sort((left, right) => left.start - right.start);

  for (const run of groupAdjacentStatements(source, sorted)) {
    const [first] = run;
    const last = run.at(-1) ?? first;
    const prevEnd = skipTriviaBackward(source, first.start);
    const nextStart = skipTriviaForward(source, last.end);
    const needsAsiGuard =
      prevEnd > source.contentStart &&
      !ASI_SAFE_PREV_CHARS.has(code[prevEnd - 1]!) &&
      nextStart < code.length &&
      isAsiContinuationStart(code, nextStart);

    for (const stmt of run) {
      if (needsAsiGuard && stmt === last) {
        yield { start: stmt.start, end: stmt.end, replacement: ";" };
        continue;
      }
      const fullLine = getFullLineRemovalSpan(source, stmt.start, stmt.end);
      yield fullLine
        ? { start: fullLine.start, end: fullLine.end, replacement: "" }
        : createRemovalEdit(source, stmt.start, stmt.end);
    }
  }
}

function* collectCandidateBindings(prunable: PrunableBindings): Generator<Binding> {
  for (const entry of prunable.imports) {
    if (entry.namespaceSpec?.binding) {
      yield entry.namespaceSpec.binding;
    }
    yield* entry.namedSpecs
      .values()
      .map((named) => named.binding)
      .filter((binding): binding is Binding => binding !== undefined);
  }
  yield* prunable.importEquals.values().map((entry) => entry.binding);
  for (const requireVar of prunable.requireVars) {
    for (const declarator of requireVar.declarators) {
      if (declarator.kind === "identifier") {
        yield declarator.binding;
      } else {
        yield* declarator.boundProps.values().map((prop) => prop.binding);
      }
    }
  }
}

/**
 * Plan non-overlapping source-text edits to prune import and `require` bindings
 * whose references were all folded, while preserving token boundaries,
 * ASI statement boundaries, rest-destructuring semantics, and kept comments.
 */
export function* planPruningEdits(
  source: SourceContext,
  prunable: PrunableBindings,
  foldedSpans: readonly Span[],
): Generator<TextEdit> {
  const unusedBindings = collectUnusedBindings(collectCandidateBindings(prunable), foldedSpans);
  if (unusedBindings.size === 0) {
    return;
  }

  const prepared = prepareSource(source);

  const removableImportEquals = prunable.importEquals
    .values()
    .filter(({ decl, binding }) => !isInsideSpan(decl, foldedSpans) && unusedBindings.has(binding))
    .map(({ decl }) => decl);

  const importPlans = prunable.imports.map((entry) =>
    planImportPrune(prepared, entry, unusedBindings, foldedSpans),
  );

  const requirePlans = prunable.requireVars.map((requireVar) =>
    planRequireVarPrune(prepared, requireVar, unusedBindings, foldedSpans),
  );

  yield* Iterator.concat(importPlans, requirePlans).flatMap((plan) => plan.edits);

  const statementRemovals = Iterator.concat(
    Iterator.concat(importPlans, requirePlans)
      .map((plan) => plan.statement)
      .filter((statement): statement is Span => statement !== undefined),
    removableImportEquals,
  );

  yield* finalizeStatementRemovals(prepared, statementRemovals);
}
