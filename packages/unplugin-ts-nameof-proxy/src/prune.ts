import {
  type Binding,
  BindingFlags,
  type BindingProperty,
  type Comment,
  type Import,
  type ImportDeclaration,
  type RestElement,
  type SourceFile,
  type Span,
  TokenKind,
  type TokenList,
  type TSImportEqualsDeclaration,
  type VariableDeclaration,
} from "yuku";
import { is } from "yuku/utils";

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
      readonly properties: readonly (BindingProperty | RestElement)[];
      readonly hasRestElement: boolean;
      readonly boundProps: readonly BoundObjectProperty[];
    };

export interface PrunableRequireVar {
  readonly decl: VariableDeclaration;
  readonly removableStatement: boolean;
  readonly declarators: readonly ParsedRequireDeclarator[];
}

const ASI_SAFE_PREV_TOKENS: ReadonlySet<TokenKind> = new Set([
  TokenKind.Semicolon,
  TokenKind.LeftBrace,
  TokenKind.Colon,
]);

const ASI_CONTINUATION_TOKENS: ReadonlySet<TokenKind> = new Set([
  TokenKind.LeftBracket,
  TokenKind.LeftParen,
  TokenKind.LessThan,
  TokenKind.RegexLiteral,
  TokenKind.Slash,
  TokenKind.NoSubstitutionTemplate,
  TokenKind.TemplateHead,
  TokenKind.Plus,
  TokenKind.Minus,
]);

function isInsideSpan(node: Span, spans: readonly Span[]): boolean {
  return spans.some((span) => node.start >= span.start && node.end <= span.end);
}

function collectUnusedBindings(
  bindings: readonly Binding[],
  foldedSpans: readonly Span[],
): ReadonlySet<Binding> {
  return new Set(
    bindings.filter(
      (binding) =>
        !binding.has(BindingFlags.Exported) &&
        binding.references.length > 0 &&
        binding.references.every((ref) => isInsideSpan(ref.node, foldedSpans)),
    ),
  );
}

function isMergingToken(tokens: TokenList, index: number): boolean {
  return tokens.isIdentifierLike(index) || tokens.isNumericLiteral(index);
}

function createRemovalEdit(tokens: TokenList, start: number, end: number): TextEdit {
  const prevTok = tokens.before(start);
  const nextTok = tokens.after(end);
  const mergesTokens =
    prevTok !== -1 &&
    nextTok !== -1 &&
    tokens.end(prevTok) === start &&
    tokens.start(nextTok) === end &&
    isMergingToken(tokens, prevTok) &&
    isMergingToken(tokens, nextTok);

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
  code: string,
  start: number,
  end: number,
  comments: readonly Comment[],
): Span | undefined {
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
    const comment = comments.find((item) => item.start === cursor);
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

function groupContiguousIndices(
  length: number,
  indices: ReadonlySet<number>,
): readonly (readonly [number, number])[] {
  return Array.from({ length }, (_, index) => index)
    .filter((index) => indices.has(index))
    .reduce<Array<[number, number]>>((runs, index) => {
      const previous = runs[runs.length - 1];
      if (previous && previous[1] === index - 1) {
        previous[1] = index;
      } else {
        runs.push([index, index]);
      }
      return runs;
    }, []);
}

function planCommaListRemovals(
  file: SourceFile,
  items: readonly Span[],
  removedIndices: ReadonlySet<number>,
): readonly TextEdit[] {
  if (removedIndices.size === 0) {
    return [];
  }

  const { source: code, tokens, comments } = file;

  return groupContiguousIndices(items.length, removedIndices).flatMap(([startIdx, endIdx]) => {
    const startItem = items[startIdx]!;
    const endItem = items[endIdx]!;

    if (endIdx < items.length - 1) {
      const commaTok = tokens.after(endItem.end);
      if (commaTok === -1 || tokens.kind(commaTok) !== TokenKind.Comma) {
        return [];
      }
      const commaEnd = tokens.end(commaTok);
      const fullLine = getFullLineRemovalSpan(code, startItem.start, commaEnd, comments);
      if (fullLine) {
        return [{ start: fullLine.start, end: fullLine.end, replacement: "" }];
      }
      return [createRemovalEdit(tokens, startItem.start, skipHorizontalSpaces(code, commaEnd))];
    }

    if (startIdx === 0) {
      return [];
    }

    const prevItem = items[startIdx - 1]!;
    const afterTok = tokens.after(endItem.end);
    const commaBeforeTok = tokens.after(prevItem.end);
    const commaBefore = commaBeforeTok !== -1 ? tokens.start(commaBeforeTok) : -1;
    const hasCommaBefore = commaBeforeTok !== -1 && tokens.kind(commaBeforeTok) === TokenKind.Comma;

    if (afterTok !== -1 && tokens.kind(afterTok) === TokenKind.Comma) {
      const trailingCommaEnd = tokens.end(afterTok);
      const fullLine = getFullLineRemovalSpan(code, startItem.start, trailingCommaEnd, comments);
      if (fullLine) {
        return [{ start: fullLine.start, end: fullLine.end, replacement: "" }];
      }
      const canTrimLeadingHorizontalSpaces =
        hasCommaBefore && /^[ \t]*$/.test(code.slice(commaBefore + 1, startItem.start));
      const removeStart = canTrimLeadingHorizontalSpaces ? commaBefore + 1 : startItem.start;
      return [createRemovalEdit(tokens, removeStart, trailingCommaEnd)];
    }

    if (!hasCommaBefore) {
      return [];
    }

    const fullLine = getFullLineRemovalSpan(code, startItem.start, endItem.end, comments);
    if (fullLine) {
      return [
        { start: commaBefore, end: commaBefore + 1, replacement: "" },
        { start: fullLine.start, end: fullLine.end, replacement: "" },
      ];
    }

    if (!hasCommentInRange(comments, commaBefore + 1, startItem.start)) {
      return [createRemovalEdit(tokens, commaBefore, endItem.end)];
    }

    return [
      { start: commaBefore, end: commaBefore + 1, replacement: "" },
      createRemovalEdit(tokens, startItem.start, endItem.end),
    ];
  });
}

function findNamedImportCloseBrace(tokens: TokenList, lastNamedEnd: number): number | undefined {
  let tok = tokens.after(lastNamedEnd);
  if (tok !== -1 && tokens.kind(tok) === TokenKind.Comma) {
    tok = tokens.after(tokens.end(tok));
  }
  return tok !== -1 && tokens.kind(tok) === TokenKind.RightBrace ? tokens.end(tok) : undefined;
}

function planImportPrune(
  file: SourceFile,
  decl: ImportDeclaration,
  unusedBindings: ReadonlySet<Binding>,
  foldedSpans: readonly Span[],
): { readonly statement?: Span; readonly edits: readonly TextEdit[] } {
  if (isInsideSpan(decl, foldedSpans)) {
    return { edits: [] };
  }

  const defaultSpec = decl.specifiers.find(is.ImportDefaultSpecifier);
  const namespaceSpec = decl.specifiers.find(is.ImportNamespaceSpecifier);
  const namedSpecs = decl.specifiers.filter(is.ImportSpecifier);

  const namespaceBinding = namespaceSpec ? file.bindingOf(namespaceSpec.local) : null;
  const keepNamespace =
    namespaceSpec !== undefined && !(namespaceBinding && unusedBindings.has(namespaceBinding));

  const removedNamedIndices = new Set(
    namedSpecs.flatMap((spec, index) => {
      const binding = file.bindingOf(spec.local);
      return binding && unusedBindings.has(binding) ? [index] : [];
    }),
  );
  const remainingNamedCount = namedSpecs.length - removedNamedIndices.size;

  if (!defaultSpec && !keepNamespace && remainingNamedCount === 0) {
    return { statement: decl, edits: [] };
  }

  if (defaultSpec && !keepNamespace && remainingNamedCount === 0) {
    if (namespaceSpec) {
      return { edits: [createRemovalEdit(file.tokens, defaultSpec.end, namespaceSpec.end)] };
    }
    const lastNamed = namedSpecs[namedSpecs.length - 1];
    const closeBraceEnd = lastNamed
      ? findNamedImportCloseBrace(file.tokens, lastNamed.end)
      : undefined;
    return {
      edits:
        closeBraceEnd !== undefined
          ? [createRemovalEdit(file.tokens, defaultSpec.end, closeBraceEnd)]
          : [],
    };
  }

  if (remainingNamedCount > 0 && removedNamedIndices.size > 0) {
    return {
      edits: planCommaListRemovals(file, namedSpecs, removedNamedIndices),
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
  file: SourceFile,
  requireVar: PrunableRequireVar,
  unusedBindings: ReadonlySet<Binding>,
  foldedSpans: readonly Span[],
): { readonly statement?: Span; readonly edits: readonly TextEdit[] } {
  if (isInsideSpan(requireVar.decl, foldedSpans)) {
    return { edits: [] };
  }

  const removedDeclIndices = new Set(
    requireVar.declarators
      .filter((parsed) => isDeclaratorCompletelyUnused(parsed, unusedBindings))
      .map((parsed) => parsed.index),
  );

  if (removedDeclIndices.size === requireVar.decl.declarations.length) {
    return requireVar.removableStatement
      ? { statement: requireVar.decl, edits: [] }
      : { edits: [] };
  }

  const declEdits = planCommaListRemovals(file, requireVar.decl.declarations, removedDeclIndices);

  const partialPatternEdits = requireVar.declarators.flatMap((parsed) => {
    if (
      removedDeclIndices.has(parsed.index) ||
      parsed.kind !== "objectPattern" ||
      parsed.hasRestElement
    ) {
      return [];
    }
    const removedPropIndices = new Set(
      parsed.boundProps
        .filter(({ binding }) => unusedBindings.has(binding))
        .map(({ index }) => index),
    );
    return planCommaListRemovals(file, parsed.properties, removedPropIndices);
  });

  return { edits: [...declEdits, ...partialPatternEdits] };
}

function finalizeStatementRemovals(
  file: SourceFile,
  statements: readonly Span[],
): readonly TextEdit[] {
  if (statements.length === 0) {
    return [];
  }

  const { source: code, tokens, comments } = file;
  const sorted = [...statements].sort((left, right) => left.start - right.start);
  const runs = sorted.reduce<Span[][]>((groups, stmt) => {
    const previousGroup = groups[groups.length - 1];
    const previousStmt = previousGroup?.[previousGroup.length - 1];
    const nextTok = previousStmt ? tokens.after(previousStmt.end) : -1;
    if (previousGroup && nextTok !== -1 && tokens.start(nextTok) === stmt.start) {
      previousGroup.push(stmt);
    } else {
      groups.push([stmt]);
    }
    return groups;
  }, []);

  return runs.flatMap((run) => {
    const first = run[0]!;
    const last = run[run.length - 1]!;
    const prevTok = tokens.before(first.start);
    const nextTok = tokens.after(last.end);
    const needsAsiGuard =
      prevTok !== -1 &&
      !ASI_SAFE_PREV_TOKENS.has(tokens.kind(prevTok)) &&
      nextTok !== -1 &&
      ASI_CONTINUATION_TOKENS.has(tokens.kind(nextTok));

    return run.map((stmt) => {
      if (needsAsiGuard && stmt === last) {
        return { start: stmt.start, end: stmt.end, replacement: ";" };
      }
      const fullLine = getFullLineRemovalSpan(code, stmt.start, stmt.end, comments);
      return fullLine
        ? { start: fullLine.start, end: fullLine.end, replacement: "" }
        : createRemovalEdit(tokens, stmt.start, stmt.end);
    });
  });
}

/**
 * Plan non-overlapping source-text edits to prune import and `require` bindings
 * whose references were all folded, while preserving token boundaries,
 * ASI statement boundaries, rest-destructuring semantics, and kept comments.
 */
export function planPruningEdits(
  file: SourceFile,
  targetImports: readonly Import[],
  requireVars: readonly PrunableRequireVar[],
  requireBindings: readonly Binding[],
  foldedSpans: readonly Span[],
): readonly TextEdit[] {
  const importBindings = targetImports.flatMap((imp) =>
    imp.local?.has(BindingFlags.ValueImport) ? [imp.local] : [],
  );

  const unusedBindings = collectUnusedBindings(
    [...importBindings, ...requireBindings],
    foldedSpans,
  );
  if (unusedBindings.size === 0) {
    return [];
  }

  const importDeclarations = Array.from(
    new Set(
      targetImports.flatMap((imp) => {
        if (imp.kind !== "named" && imp.kind !== "namespace") {
          return [];
        }
        const parent = file.parentOf(imp.node);
        return is.ImportDeclaration(parent) ? [parent] : [];
      }),
    ),
  );

  const importEqualsStatements = targetImports.flatMap((imp): TSImportEqualsDeclaration[] =>
    imp.kind === "importEquals" &&
    is.TSImportEqualsDeclaration(imp.node) &&
    imp.local !== null &&
    !isInsideSpan(imp.node, foldedSpans) &&
    unusedBindings.has(imp.local)
      ? [imp.node]
      : [],
  );

  const importPlans = importDeclarations.map((decl) =>
    planImportPrune(file, decl, unusedBindings, foldedSpans),
  );

  const requirePlans = requireVars.map((requireVar) =>
    planRequireVarPrune(file, requireVar, unusedBindings, foldedSpans),
  );

  const statementRemovals = [
    ...importPlans.flatMap((plan) => (plan.statement ? [plan.statement] : [])),
    ...importEqualsStatements,
    ...requirePlans.flatMap((plan) => (plan.statement ? [plan.statement] : [])),
  ];

  const partialEdits = [
    ...importPlans.flatMap((plan) => plan.edits),
    ...requirePlans.flatMap((plan) => plan.edits),
  ];

  return [...partialEdits, ...finalizeStatementRemovals(file, statementRemovals)];
}
