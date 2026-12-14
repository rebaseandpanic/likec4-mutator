/**
 * Text-edit operations and checks that target the steps of dynamic views.
 */
import { CstUtils, GrammarUtils, type CstNode } from 'langium';
import { commentRanges, isLikeC4Id } from '../parser/grammar.js';
import type { ParsedDocument } from '../parser/types.js';
import type { ImplicitFlowRemoval } from '../query/types.js';
import { resolveFqnRef } from '../query/fqn.js';
import { readMarkdownOrString } from '../query/likec4-text.js';
import { readKindRelationshipStyle } from '../query/style-read.js';
import type { ViewAstNode, ViewDeclaration, ViewStepBlockPart, ViewStepParent, ViewStepStatementEntry } from '../query/view-index.js';
import type { ViewReferenceResolver } from '../query/view-resolver.js';
import type { WorkspaceIndex } from '../query/workspace-index.js';
import { BodyInsertions } from './body-layout.js';
import { formatStepText, generateStep, STEP_TEXT_FIELDS, usesMarkdown, type GenerateStepOpts } from './codegen.js';
import { buildRemovalEdit, removalEditsForRanges } from './cst-helpers.js';
import { getNodeIndent } from './indent.js';
import { lineEndingOf, type LineEnding, type TextEdit } from './text-edit.js';
import { formatFlowTitle, type TextInput } from './text-values.js';
import { stepBoundary, type StepPathScope } from './view-address.js';
import { checkReferenceInput, checkStyle, InvalidWriteError } from './write-checks.js';

/**
 * A step of a dynamic view as a write gives it (US-9): `source` and
 * `target` in LikeC4's sense — the element the interaction goes from and
 * the one it goes to (D36). Both accept a written reference or a canonical
 * imported identity visible in the view's document. `backward` is written
 * `target <- source`.
 */
export interface ViewStepSpec {
  source: string;
  target: string;
  /** Default `forward` */
  direction?: 'forward' | 'backward';
  /** A declared relationship kind; a forward step only (D38) */
  kind?: string;
  /** How the kind is written: `-[kind]->` (`bracket`, default) or `.kind` (`dot`) */
  kindForm?: 'bracket' | 'dot';
  /** Ordinary title after the target, Markdown title in the body. */
  title?: TextInput;
  description?: TextInput;
  technology?: TextInput;
  notes?: TextInput;
  notation?: TextInput;
  /** The id of a dynamic view */
  navigateTo?: string;
  color?: string;
  line?: string;
  head?: string;
  tail?: string;
}

const STYLE_FIELDS = ['color', 'line', 'head', 'tail'] as const;

/** Whether `fqn` is below `ancestor`. */
function isDescendant(fqn: string, ancestor: string): boolean {
  return fqn.startsWith(`${ancestor}.`);
}

/**
 * Check a step for the dynamic view `view` and return its generator fields
 * (without the indentation).  Rejected, on `<field>.<name>`: an endpoint
 * that is not a reference or does not resolve to an element in the view's
 * document scope (LikeC4 links step endpoints there, D25); endpoints that
 * are a parent and its descendant (LikeC4: `Invalid parent-child
 * relationship`; a step from an element to itself is valid) — on `target`; a direction or kind form that
 * is not one of its values; a kind that is not a declared relationship
 * kind, or a kind on a backward step (D38, no connector has both); a
 * `navigateTo` that is not a dynamic view; a body string that is not a
 * string; a style value as `checkStyle` rejects it.
 *
 * @param field   - The option holding the step: `step`, `steps[i]`, `patch`
 * @param patched - Check only these fields (the fields a patch gives) —
 *                  and D38 on the whole step; by default every field
 */
export function checkViewStep(
  view: ViewDeclaration,
  step: ViewStepSpec,
  resolver: ViewReferenceResolver,
  workspace: WorkspaceIndex,
  field: string,
  patched?: ReadonlySet<string>,
): Omit<GenerateStepOpts, 'indent'> {
  return checkStepFields(view, { step, patched }, resolver, workspace, field);
}

type StepCheckInput =
  | { step: ViewStepSpec; patched?: ReadonlySet<string> }
  | { step: Omit<ViewStepSpec, 'source' | 'direction'>; source: string; direction: 'forward' };

/** Check a newly authored forward hop against its final source. */
export function checkForwardViewHop(
  view: ViewDeclaration, step: Omit<ViewStepSpec, 'source' | 'direction'>, source: string,
  resolver: ViewReferenceResolver, workspace: WorkspaceIndex, field: string,
): Omit<GenerateStepOpts, 'indent'> {
  return checkStepFields(view, { step, source, direction: 'forward' }, resolver, workspace, field);
}

function checkStepFields(
  view: ViewDeclaration, input: StepCheckInput, resolver: ViewReferenceResolver, workspace: WorkspaceIndex, field: string,
): Omit<GenerateStepOpts, 'indent'> {
  const { step } = input;
  const patched = 'patched' in input ? input.patched : undefined;
  const checks = (key: string): boolean => patched === undefined || patched.has(key);
  if (typeof step !== 'object' || step === null) {
    throw new InvalidWriteError(field, `expected a step { source, target, ... }, got ${JSON.stringify(step)}`);
  }
  const sourceText = (): string => 'source' in input ? input.source : input.step.source;
  const endpoint = (key: 'source' | 'target'): { fqn: string; spelling: string } | undefined => {
    const text = key === 'source' ? sourceText() : step.target;
    if (!checks('source') && !checks('target')) return undefined;
    if (checks(key)) checkReferenceInput(text, `${field}.${key}`);
    const resolved = resolver.resolveElementInput(view, text);
    if (!resolved && checks(key)) {
      throw new InvalidWriteError(
        `${field}.${key}`,
        `'${text}' does not resolve to an element in the document of view '${view.id}' (a name must be unique in that document, or qualified); LikeC4 would report: Could not resolve reference`,
      );
    }
    return resolved;
  };
  const source = endpoint('source');
  const target = endpoint('target');
  if (source && target && (isDescendant(source.fqn, target.fqn) || isDescendant(target.fqn, source.fqn))) {
    throw new InvalidWriteError(
      `${field}.target`,
      `'${step.target}' (${target.fqn}) and '${sourceText()}' (${source.fqn}) are a parent and its descendant; LikeC4 rejects such a step (Invalid parent-child relationship)`,
    );
  }

  const requestedDirection = 'direction' in input ? input.direction : input.step.direction;
  const direction = requestedDirection ?? 'forward';
  if (direction !== 'forward' && direction !== 'backward') {
    throw new InvalidWriteError(`${field}.direction`, `${JSON.stringify(requestedDirection)} is not a direction: expected forward or backward`);
  }
  const kindForm = step.kindForm ?? 'bracket';
  if (kindForm !== 'bracket' && kindForm !== 'dot') {
    throw new InvalidWriteError(`${field}.kindForm`, `${JSON.stringify(step.kindForm)} is not a kind form: expected bracket or dot`);
  }
  if (step.kind !== undefined) {
    if (checks('kind') && (typeof step.kind !== 'string' || !isLikeC4Id(step.kind))) {
      throw new InvalidWriteError(`${field}.kind`, `${JSON.stringify(step.kind)} is not a relationship kind name`);
    }
    if (checks('kind') && !resolver.isRelationshipKind(step.kind)) {
      throw new InvalidWriteError(
        `${field}.kind`,
        `relationship kind '${step.kind}' is not declared by a specification of the loaded files (\`specification { relationship ${step.kind} }\`)`,
      );
    }
    if (direction === 'backward') {
      throw new InvalidWriteError(
        patched === undefined || patched.has('kind') ? `${field}.kind` : `${field}.direction`,
        `a backward step cannot have a relationship kind: LikeC4 has no connector for both (write it forward, or without the kind)`,
      );
    }
  }
  if (step.navigateTo !== undefined && checks('navigateTo')) {
    if (typeof step.navigateTo !== 'string' || !isLikeC4Id(step.navigateTo)) {
      throw new InvalidWriteError(`${field}.navigateTo`, `${JSON.stringify(step.navigateTo)} is not a view id`);
    }
    if (resolver.resolveViewText(step.navigateTo, 'dynamic') === undefined) {
      throw new InvalidWriteError(`${field}.navigateTo`, `'${step.navigateTo}' is not a declared dynamic view; a step navigates to dynamic views only`);
    }
  }
  for (const key of STEP_TEXT_FIELDS) {
    const value = step[key];
    if (checks(key) && value !== undefined) formatStepText(key, value, { indent: '' }, `${field}.${key}`);
  }
  const style = Object.fromEntries(STYLE_FIELDS.flatMap((key) => (step[key] === undefined ? [] : [[key, step[key]]])));
  checkStyle(Object.fromEntries(Object.entries(style).filter(([key]) => checks(key))), 'relationship', workspace, field);

  return {
    source: source?.spelling ?? sourceText(),
    target: target?.spelling ?? step.target,
    direction,
    ...(step.kind !== undefined && { kind: step.kind, kindForm }),
    ...Object.fromEntries(STEP_TEXT_FIELDS.flatMap((key) => (step[key] === undefined ? [] : [[key, step[key]]]))),
    ...(step.navigateTo !== undefined && { navigateTo: step.navigateTo }),
    ...(Object.keys(style).length > 0 && { style }),
  };
}

/** Where a new step statement goes, resolved from an insertion path (D24). */
export interface StepInsertion {
  /** The `par` block it goes into; undefined at the top level */
  parallel?: ViewStepStatementEntry;
  /** A written statement body, including a separately addressed part. */
  container?: ViewStepParent;
  /** The statement it goes before; undefined to append (after the last statement of its level) */
  before?: ViewStepStatementEntry;
}

/**
 * An insertion boundary in a dynamic view's statement list. The `legacy`
 * scope addresses the root list and the body of a top-level parallel block.
 * The `written` scope also addresses nested flow and part bodies. The final
 * index inserts before that statement or appends at the list's length.
 * An omitted path appends to the root list.
 *
 * @throws {InvalidWriteError} on `field` for an invalid boundary, including
 *   a path into a single step or chain or a path in a list of parts
 */
export function stepInsertion(view: ViewDeclaration, path: readonly number[] | undefined, field = 'path', scope: StepPathScope = 'legacy'): StepInsertion {
  if (path === undefined) return {};
  const boundary = stepBoundary(view, path, field, scope);
  if (boundary.kind !== 'statements') throw new InvalidWriteError(field, `${JSON.stringify(path)} does not address a statement boundary`);
  const parent = boundary.parent;
  const before = boundary.entries[boundary.index];
  return {
    ...(parent && { container: parent }),
    ...(parent && 'form' in parent && parent.form === 'parallel' && { parallel: parent }),
    ...(before && { before }),
  };
}

/** The first whole-line comment attached to this step, or its first token. */
export function attachedStepStart(fullText: string, offset: number): number {
  const startsLine = (at: number): boolean =>
    /^[ \t]*$/.test(fullText.slice(fullText.lastIndexOf('\n', at - 1) + 1, at));
  if (!startsLine(offset)) return offset;
  for (const comment of commentRanges(fullText).filter((item) => item.end <= offset).reverse()) {
    if (!/^[ \t]*\r?\n[ \t]*$/.test(fullText.slice(comment.end, offset)) || !startsLine(comment.offset)) break;
    offset = comment.offset;
  }
  return offset;
}

/** Patch the title token on the selected flow or part, leaving its body and comments in place. */
export function flowTitleEdits(
  doc: ParsedDocument, node: ViewAstNode, keyword: string, title: string | null | undefined,
): TextEdit[] {
  if (title === undefined) return [];
  const cst = node.$cstNode as CstNode | undefined;
  const old = GrammarUtils.findNodeForProperty(cst, 'title');
  if (title === null) {
    if (!old) return [];
    let offset = old.offset;
    while (offset > 0 && /[ \t]/.test(doc.fullText[offset - 1]!)) offset--;
    return [{ offset, end: old.end, newText: '' }];
  }
  if (node.title === title) return [];
  const literal = formatFlowTitle(title, keyword, 'patch.title', old?.text);
  if (old) return [{ offset: old.offset, end: old.end, newText: literal }];
  const token = GrammarUtils.findNodeForKeyword(cst, keyword);
  if (!token) throw new InvalidWriteError('address', 'the selected flow has no recovered keyword');
  return [{ offset: token.end, end: token.end, newText: ` ${literal}` }];
}

/**
 * The edits that write the statement produced by `text` (given the
 * indentation of its level) at `insertion` in the dynamic view `view`.  At
 * the top level, appending puts it right after the last step statement
 * (before whatever body item follows it); with no step statement, after the
 * last body item, or before it when that is an `autoLayout` rule.  A
 * declaration without a body gets one.  `others` are the operation's other
 * edits of the same document (see `BodyInsertions.apply`).
 */
export function insertStepEdits(
  doc: ParsedDocument,
  view: ViewDeclaration,
  insertion: StepInsertion,
  text: (indent: string) => string,
  others: readonly TextEdit[] = [],
): TextEdit[] {
  const { fullText } = doc;
  const indent = getNodeIndent(view.node, fullText);
  const eol = lineEndingOf(fullText);
  const before = insertion.before?.node.$cstNode?.offset;
  const stepAnchor = before === undefined ? undefined : attachedStepStart(fullText, before);
  if (!view.body) {
    const end = view.node.$cstNode?.end;
    if (end === undefined) throw new Error(`internal: view '${view.id}' has no CST node`);
    return [{ offset: end, end, newText: ` {${eol}${text(indent + '  ')}${eol}${indent}}`, preserveLineEndings: true }];
  }
  const container = insertion.container ?? insertion.parallel;
  if (container) {
    const block = 'form' in container ? container.node : container.owner;
    if (!block) throw new Error('internal: step body without an AST node');
    const cst = block.$cstNode;
    if (!cst) throw new Error('internal: par block without a CST node');
    const inserts = BodyInsertions.forBlock(cst as Parameters<typeof BodyInsertions.forBlock>[0], fullText, getNodeIndent(block, fullText), eol);
    const line = text(inserts.innerIndent) + eol;
    if (stepAnchor === undefined) inserts.append(line);
    else inserts.before(stepAnchor, line);
    return inserts.apply(others);
  }
  const inserts = BodyInsertions.forViewBody(view.body as Parameters<typeof BodyInsertions.forViewBody>[0], fullText, indent, eol);
  const line = text(inserts.innerIndent) + eol;
  let anchor = stepAnchor;
  if (insertion.before === undefined) {
    const items = [...view.rules.map((r) => ({ node: r.node, layout: r.kind === 'autoLayout' })), ...view.steps.map((s) => ({ node: s.node, layout: false }))].sort(
      (a, b) => (a.node.$cstNode?.offset ?? 0) - (b.node.$cstNode?.offset ?? 0),
    );
    const lastStep = view.steps.at(-1);
    if (lastStep) {
      const end = lastStep.node.$cstNode?.end ?? 0;
      anchor = items.find((item) => (item.node.$cstNode?.offset ?? 0) >= end)?.node.$cstNode?.offset;
    } else if (items.at(-1)?.layout) {
      anchor = items.at(-1)!.node.$cstNode?.offset;
    }
  }
  if (anchor === undefined) inserts.append(line);
  else inserts.before(anchor, line);
  return inserts.apply(others);
}

/** The text of a single step statement at `indent`. */
export function stepText(fields: Omit<GenerateStepOpts, 'indent'>, lineEnding: LineEnding): (indent: string) => string {
  return (indent) => generateStep({ indent, ...fields }, lineEnding);
}

/**
 * Patch of `LikeC4Mutator.updateViewStep` (US-10): each field given
 * replaces the step's value; `null` removes an optional one (`kind`,
 * `title`, a body string, `navigateTo`, a style field).  `source`,
 * `target` and `direction` are meant as for {@link ViewStepSpec} (D36).
 */
export interface ViewStepPatch {
  source?: string;
  target?: string;
  direction?: 'forward' | 'backward';
  kind?: string | null;
  kindForm?: 'bracket' | 'dot';
  title?: TextInput | null;
  description?: TextInput | null;
  technology?: TextInput | null;
  notes?: TextInput | null;
  notation?: TextInput | null;
  navigateTo?: string | null;
  color?: string | null;
  line?: string | null;
  head?: string | null;
  tail?: string | null;
}

/** Fields of a chain segment a patch may change (D31). */
const SEGMENT_FIELDS: ReadonlySet<string> = new Set([
  'kind',
  'kindForm',
  'title',
  'description',
  'technology',
  'notes',
  'notation',
  'navigateTo',
  'color',
  'line',
  'head',
  'tail',
]);

/** Body keys of a step, as the grammar writes them. */
const NON_TEXT_BODY_KEYS = ['navigateTo', ...STYLE_FIELDS] as const;

/** A CST node, as far as a step patch reads it. */
interface StepCst {
  offset: number;
  end: number;
  text: string;
  hidden?: boolean;
  content?: StepCst[];
}

/** The leaves of `node`, hidden ones (comments) left out. */
function tokens(node: StepCst): StepCst[] {
  return node.content ? node.content.flatMap(tokens) : node.hidden ? [] : [node];
}

/** The step a segment node holds, as written, with the CST it needs. */
export interface WrittenStep {
  node: ViewAstNode;
  /** The left reference as written; undefined for a later chain segment (its source is the previous segment) */
  left?: ViewAstNode;
  right: ViewAstNode;
  backward: boolean;
  kind?: string;
  kindForm?: 'bracket' | 'dot';
  title?: string;
}

/** The step written in the segment node `node` (`Step` or `StepSeries`). */
export function writtenStep(node: ViewAstNode): WrittenStep {
  const later = node.$type === 'StepSeries';
  const dot = node.dotKind as ViewAstNode | undefined;
  const kind = ((node.kind as { $refText?: string } | undefined)?.$refText ?? (dot?.kind as { $refText?: string } | undefined)?.$refText) || undefined;
  return {
    node,
    ...(!later && { left: node.source as ViewAstNode }),
    right: node.target as ViewAstNode,
    backward: node.isBackward === true,
    ...(kind !== undefined && { kind, kindForm: dot ? 'dot' : 'bracket' }),
    ...(typeof node.title === 'string' && { title: node.title }),
  };
}

/** The connector of a step as the grammar writes it. */
function connector(backward: boolean, kind: string | undefined, form: 'bracket' | 'dot'): string {
  if (backward) return '<-';
  if (kind === undefined) return '->';
  return form === 'dot' ? `.${kind}` : `-[${kind}]->`;
}

/** The result of {@link updateStepEdits}: the edits and the AST nodes they replace. */
export interface StepUpdate {
  edits: TextEdit[];
  /** Nodes whose text the edits replace or remove (their references do not survive) */
  removed: Set<object>;
}

/**
 * The edits that apply `patch` to the step `segment` (a `Step` or a later
 * chain segment `StepSeries`), whose final fields `final` the caller has
 * checked: the left and right references, the connector and the inline
 * title are replaced token by token when they change, body properties per
 * field (`null` removes one, a new one is added at the end of the body, a
 * missing body is created).  Everything else — comments included — is kept.
 */
export function updateStepEdits(
  doc: ParsedDocument,
  segment: ViewAstNode,
  patch: ViewStepPatch,
  final: { left?: string; right: string; backward: boolean; kind?: string; kindForm: 'bracket' | 'dot' },
): StepUpdate {
  const { fullText } = doc;
  const step = writtenStep(segment);
  const edits: TextEdit[] = [];
  const removed = new Set<object>();
  const span = (node: ViewAstNode): { offset: number; end: number } => node.$cstNode!;
  const replace = (node: ViewAstNode, text: string): void => {
    const { offset, end } = span(node);
    if (fullText.slice(offset, end) === text) return;
    edits.push({ offset, end, newText: text });
    removed.add(node);
  };

  if (step.left && final.left !== undefined) replace(step.left, final.left);
  replace(step.right, final.right);

  // The connector: the tokens between the left side (the left reference,
  // or the previous segment) and the right reference.
  const leftEnd = span((segment.source as ViewAstNode | undefined) ?? step.right).end;
  const rightStart = span(step.right).offset;
  const own = tokens(segment.$cstNode as unknown as StepCst);
  const between = own.filter((t) => t.offset >= leftEnd && t.end <= rightStart);
  const wanted = connector(final.backward, final.kind, final.kindForm);
  const current = connector(step.backward, step.kind, step.kindForm ?? 'bracket');
  if (wanted !== current && between.length > 0) {
    edits.push({ offset: between[0]!.offset, end: between.at(-1)!.end, newText: wanted });
  }

  const custom = segment.custom as (ViewAstNode & { props?: ViewAstNode[] }) | undefined;
  const props = custom?.props ?? [];
  const bodyStart = custom ? span(custom).offset : span(segment).end;
  const titleToken = own.find((t) => t.offset >= span(step.right).end && t.end <= bodyStart && /^['"]/.test(t.text));
  const bodyTitle = patch.title != null && (usesMarkdown(patch.title) || props.some((prop) => prop.key === 'title'));
  const indent = getNodeIndent(segment, fullText);
  const lineEnding = lineEndingOf(fullText);
  if (patch.title !== undefined && !bodyTitle) {
    if (patch.title === null) {
      if (titleToken) {
        let start = titleToken.offset;
        while (start > 0 && (fullText[start - 1] === ' ' || fullText[start - 1] === '\t')) start--;
        edits.push({ offset: start, end: titleToken.end, newText: '' });
      }
    } else {
      const literal = formatStepText('title', patch.title, { indent, lineEnding }, 'patch.title');
      const at = span(step.right).end;
      if (titleToken) edits.push({ offset: titleToken.offset, end: titleToken.end, newText: literal });
      else edits.push({ offset: at, end: at, newText: ' ' + literal });
    }
  }

  const added: string[] = [];
  const removedProps: Array<{ offset: number; end: number }> = [];
  const remove = (existing: ViewAstNode[]): void => {
    for (const prop of existing) {
      removedProps.push(span(prop));
      removed.add(prop);
    }
  };
  for (const key of STEP_TEXT_FIELDS) {
    const value = patch[key];
    if (value === undefined || (key === 'title' && value !== null && !bodyTitle)) continue;
    const existing = props.filter((prop) => prop.key === key);
    const field = 'patch.' + key;
    if (value === null) {
      remove(existing);
    } else if (existing.length === 0) {
      added.push(key + ' ' + formatStepText(key, value, { indent: indent + '  ', lineEnding }, field));
    } else {
      for (const prop of existing) {
        const token = prop.value as ViewAstNode | undefined;
        if (!token?.$cstNode) continue;
        const literal = formatStepText(key, value, {
          indent: getNodeIndent(prop, fullText), lineEnding, existingLiteral: token.$cstNode.text,
        }, field);
        replace(token, literal);
      }
    }
  }
  for (const key of NON_TEXT_BODY_KEYS) {
    const value = patch[key];
    if (value === undefined) continue;
    const existing = props.filter((prop) => prop.key === key);
    if (value === null) remove(existing);
    else if (existing.length === 0) added.push(key + ' ' + value);
    else for (const prop of existing) replace(prop, key + ' ' + value);
  }
  edits.push(...removalEditsForRanges(fullText, removedProps, { keepLineComments: true }));
  if (added.length === 0) return { edits, removed };
  if (!custom) {
    // After the title (kept or replaced), else after the right reference —
    // where a title this patch adds goes too, merged before the body.
    const at = titleToken && patch.title !== null ? titleToken.end : span(step.right).end;
    const lines = added.map((line) => `${indent}  ${line}\n`).join('');
    edits.push({ offset: at, end: at, newText: ` {\n${lines}${indent}}` });
    return { edits: mergeAtSameOffset(edits), removed };
  }
  const inserts = BodyInsertions.forBlock(span(custom) as Parameters<typeof BodyInsertions.forBlock>[0], fullText, indent);
  inserts.append(added.map((line) => `${inserts.innerIndent}${line}\n`).join(''));
  return { edits: inserts.apply(edits), removed };
}

/** Zero-width edits at one offset joined into one, in the order given. */
function mergeAtSameOffset(edits: TextEdit[]): TextEdit[] {
  const result: TextEdit[] = [];
  for (const edit of edits) {
    const last = result.find((e) => e.offset === edit.offset && e.end === edit.offset && edit.end === edit.offset);
    if (last) last.newText += edit.newText;
    else result.push({ ...edit });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Moving and removing step statements; par blocks (US-11, D37, D40)
// ---------------------------------------------------------------------------

/** A carried statement and its attached comments, using the original source coordinates. */
export function stepTransfer(doc: ParsedDocument, entry: ViewStepStatementEntry) {
  const cst = entry.node.$cstNode as CstNode | undefined;
  if (!cst) throw new Error('internal: step statement without a CST node');
  const transfer = sourceTransfer(doc, cst.offset, cst.end, cst, lineEndingOf(doc.fullText));
  return { ...transfer, removal: buildRemovalEdit(doc.fullText, transfer.offset, transfer.end) };
}

/** A carried part is delimited by its own keyword and brace, including its attached comments. */
export function partTransfer(doc: ParsedDocument, part: ViewStepBlockPart) {
  const cst = part.node.$cstNode as CstNode | undefined;
  if (!part.span || !cst) throw new InvalidWriteError('from', 'the part has no complete written range');
  const { offset: keyword, end: brace } = part.span;
  const transfer = sourceTransfer(doc, keyword, brace, cst);
  const { fullText } = doc;
  const { offset, end } = transfer;
  const lineStart = fullText.lastIndexOf('\n', offset - 1) + 1;
  const tail = /^[ \t]*/.exec(fullText.slice(end))![0];
  const after = end + tail.length;
  const endsLine = after === fullText.length || fullText[after] === '\r' || fullText[after] === '\n';
  if (endsLine && /^[ \t]*$/.test(fullText.slice(lineStart, offset))) {
    return { ...transfer, removal: buildRemovalEdit(fullText, offset, end) };
  }
  const leading = /[ \t]*$/.exec(fullText.slice(lineStart, offset))![0];
  const takeAfter = part.parent.parts[0] === part || (!endsLine && tail.length > 0);
  const removal = takeAfter ? { offset, end: after, newText: '' } : { offset: offset - leading.length, end, newText: '' };
  return { ...transfer, removal };
}

function sourceTransfer(doc: ParsedDocument, from: number, through: number, cst: CstNode, normalizeTo?: LineEnding) {
  const { fullText } = doc;
  const offset = attachedStepStart(fullText, from);
  const trailing = /^[ \t]*\/\/[^\r\n]*/.exec(fullText.slice(through));
  const end = through + (trailing?.[0].length ?? 0);
  const originalIndent = getNodeIndent({ $cstNode: { offset: from } }, fullText).length;
  // The bytes inside a multiline token are part of its value, including line endings.
  const tokens = [...CstUtils.streamCst(cst.root)]
    .filter((node) => !('content' in node) && node.offset >= offset && node.end <= end && node.range.start.line !== node.range.end.line);
  const verbatim = (position: number) => tokens.some((token) => token.offset < position && position < token.end);
  const lines = fullText.slice(offset, end).match(/[^\n]*\n|[^\n]+$/g) ?? [];
  return {
    offset,
    end,
    render(indent: string) {
      let text = '';
      let start = offset;
      const anchors: Array<{ start: number; end: number; shift: number }> = [];
      for (const line of lines) {
        const newline = /\r?\n$/.exec(line)?.[0] ?? '';
        const body = line.slice(0, line.length - newline.length);
        const contentEnd = start + body.length;
        const insideToken = verbatim(start);
        const strip = insideToken ? 0 : Math.min(/^[ \t]*/.exec(body)![0].length, originalIndent);
        const prefix = insideToken || body.trim() === '' ? '' : indent;
        anchors.push({ start: start + strip, end: contentEnd, shift: text.length + prefix.length - start - strip });
        text += prefix + body.slice(strip);
        if (newline !== '') text += verbatim(contentEnd) ? newline : normalizeTo ?? newline;
        start += line.length;
      }
      return {
        text,
        offsetOf(sourceOffset: number) {
          const line = anchors.find(({ start, end }) => start <= sourceOffset && sourceOffset <= end);
          return line && sourceOffset + line.shift;
        },
      };
    },
  };
}

export type { ImplicitFlowRemoval } from '../query/types.js';

/** Plan cleanup in the original view, from each affected body out to its ancestors. */
export function planFlowRemoval(
  view: ViewDeclaration,
  selected: ReadonlySet<ViewStepParent>,
  resolver: ViewReferenceResolver,
  field: string,
  arrival?: { parent: ViewStepParent; entry: ViewStepParent },
) {
  const projection = resolver.stepContribution(view);
  const removed = new Set<ViewStepParent>();
  const ledger: ImplicitFlowRemoval[] = [];
  const keep = (node: ViewStepParent): ViewStepParent | undefined => {
    if (selected.has(node)) {
      removed.add(node);
      return undefined;
    }
    let statements = kept(node.statements);
    let parts = 'form' in node ? kept(node.parts) : undefined;
    if (arrival?.parent === node) {
      if ('form' in arrival.entry) statements = [...statements, arrival.entry];
      else parts = [...parts!, arrival.entry];
    }
    if (statements === node.statements && (!('form' in node) || parts === node.parts)) return node;

    const keyword = node.keyword;
    const effective = projection.effective(node);
    const primary = parts?.find((part) => part.keyword === 'try');
    if (primary && effective && !projection.intrinsic(primary) && parts!.length > 1) reject(node);
    const emptyTry = primary && primary.statements.length === 0 && parts!.length === 1 &&
      'form' in node && node.parts.some((part) => part.keyword === 'try' && part.statements.length > 0);
    const emptyBody = statements.length === 0 && (parts ?? []).length === 0 &&
      !(!('form' in node) && keyword === 'try');
    if (emptyTry || emptyBody) {
      if (!view.id || !keyword) throw new InvalidWriteError(field, 'the emptied flow has no written view or keyword');
      removed.add(node);
      ledger.push({ kind: keyword, view: view.id, path: [...node.path] });
      return undefined;
    }
    const candidate = 'form' in node ? { ...node, statements, parts: parts! } : { ...node, statements };
    // The enclosing try decides whether its primary can be emptied.
    if (effective && !projection.intrinsic(candidate) && ('form' in node || keyword !== 'try')) reject(node);
    return candidate;
  };
  function kept<T extends ViewStepParent>(nodes: T[]): T[] {
    const result = nodes.flatMap((node) => {
      const next = keep(node) as T | undefined;
      return next ? [next] : [];
    });
    return result.length === nodes.length && result.every((node, index) => node === nodes[index]) ? nodes : result;
  }
  function reject(node: ViewStepParent): never {
    throw new InvalidWriteError(field, `the ${node.keyword} block at ${JSON.stringify(node.path)} would hold only statements LikeC4 discards`);
  }

  const remaining = kept(view.steps);
  return { removed, ledger, hasSteps: remaining.some((statement) => projection.intrinsic(statement)) };
}

/** The exact source deletion and reference owner of a statement or a part. */
export function flowRemoval(node: ViewStepParent, field: string) {
  const owner = 'form' in node ? node.node : node.owner;
  const span = 'form' in node ? node.node.$cstNode : node.span;
  if (!owner || !span) throw new InvalidWriteError(field, `no complete source span at ${JSON.stringify(node.path)}`);
  return { owner, offset: span.offset, end: span.end, keepLineComments: true };
}

/** Outermost removals in the written tree, regardless of wrapper nesting in the AST. */
export function outerFlowRemovals(removed: ReadonlySet<ViewStepParent>): ViewStepParent[] {
  return [...removed].filter((node) => {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (removed.has(parent)) return false;
    }
    return true;
  });
}

/** The address of the same written node after implicit and explicit cuts. */
export function pathAfterFlowRemoval(view: ViewDeclaration, node: ViewStepParent, removed: ReadonlySet<ViewStepParent>): number[] {
  const parent = node.parent;
  const siblings: readonly ViewStepParent[] = 'form' in node ? (parent?.statements ?? view.steps) : node.parent.parts;
  const index = siblings.indexOf(node);
  return [...(parent ? pathAfterFlowRemoval(view, parent, removed) : []), keptBefore(siblings, index, removed)];
}

export function keptBefore(entries: readonly ViewStepParent[], index: number, removed: ReadonlySet<ViewStepParent>): number {
  return entries.slice(0, index).filter((node) => !removed.has(node)).length;
}

/** Resolve a pre-edit insertion boundary after the selected source has been cut. */
export function stepBoundaryAfterRemoval(view: ViewDeclaration, insertion: StepInsertion, removed: ReadonlySet<ViewStepParent>) {
  const parent = insertion.container ?? insertion.parallel;
  const peers = (node: ViewStepParent | undefined) => node?.statements ?? view.steps;
  const siblings = peers(parent);
  const boundary = insertion.before ? siblings.indexOf(insertion.before) : siblings.length;
  const before = siblings.slice(boundary).find((step) => !removed.has(step));
  return {
    path: [...(parent ? pathAfterFlowRemoval(view, parent, removed) : []), keptBefore(siblings, boundary, removed)],
    insertion: { ...insertion, before },
  };
}

/** Check each moved occurrence for placement and changes in computed presence. */
export function validateStepTransfer(
  before: ViewStepParent,
  after: ViewStepParent,
  oldPresence: ReturnType<ViewReferenceResolver['stepContribution']>,
  view: ViewDeclaration,
  resolver: ViewReferenceResolver,
  workspace: WorkspaceIndex,
  sameParent: boolean,
  field: string,
): void {
  const issue = 'form' in after ? stepPlacementIssue(after) : undefined;
  if (issue && (!sameParent || !('form' in before) || issue !== stepPlacementIssue(before))) throw new InvalidWriteError(field, issue);
  const presence = resolver.stepContribution(view);
  if ('form' in after && after.segments.length > 0) {
    const wasEffective = oldPresence.effective(before);
    const isEffective = presence.effective(after);
    if (wasEffective && !isEffective) {
      throw new InvalidWriteError(field, 'the destination would exclude a moved step from the computed view');
    }
    if ((!wasEffective && isEffective) || (presence.activeContext(after) && !oldPresence.activeContext(before))) {
      checkActivatedStep(after, view, resolver, workspace, field);
    }
  }
  const beforeParts = 'form' in before ? before.parts : [];
  const afterParts = 'form' in after ? after.parts : [];
  if (before.keyword !== after.keyword || before.statements.length !== after.statements.length || beforeParts.length !== afterParts.length) {
    throw new InvalidWriteError(field, 'the transferred statement changed shape');
  }
  before.statements.forEach((child, i) => validateStepTransfer(child, after.statements[i]!, oldPresence, view, resolver, workspace, true, field));
  beforeParts.forEach((part, i) => validateStepTransfer(part, afterParts[i]!, oldPresence, view, resolver, workspace, true, field));
}

/** Direct containment violations of LikeC4's dynamic-view validator. */
export function stepPlacementIssue(statement: ViewStepStatementEntry): string | undefined {
  if (statement.form === 'parallel' && statement.parent && 'form' in statement.parent && statement.parent.form === 'parallel') {
    return 'Nested parallel blocks are not allowed';
  }
  if (statement.keyword && ['if', 'when', 'else'].includes(statement.keyword)) {
    return `the '${statement.keyword}' branch must be inside an alt`;
  }
  return undefined;
}

export function checkActivatedStep(
  statement: ViewStepStatementEntry,
  view: ViewDeclaration,
  resolver: ViewReferenceResolver,
  workspace: WorkspaceIndex,
  field: string,
): void {
  let previous: string | undefined;
  try {
    for (const { node } of statement.segments) {
      previous = checkWrittenHop(view, previous, node, resolver, workspace, field);
    }
    if (statement.form === 'chain' && !resolver.stepContribution(view).intrinsic(statement)) {
      throw new InvalidWriteError(field, 'the written chain would not contribute to the computed view');
    }
  } catch (error) {
    if (error instanceof InvalidWriteError) throw new InvalidWriteError(field, error.detail);
    throw error;
  }
}

/** Check a written hop and return its resolved right endpoint for the next hop. */
export function checkWrittenHop(
  view: ViewDeclaration, sourceFqn: string | undefined, node: ViewAstNode, resolver: ViewReferenceResolver,
  workspace: WorkspaceIndex, field: string,
): string {
  const step = writtenStep(node);
  const left = sourceFqn ?? resolveFqnRef(step.left?.modelElement);
  const right = resolveFqnRef(step.right?.modelElement);
  checkViewStep(view, {
    source: step.backward ? right : left,
    target: step.backward ? left : right,
    direction: step.backward ? 'backward' : 'forward',
    kind: step.kind,
    kindForm: step.kindForm,
    title: step.title,
  }, resolver, workspace, field);
  // Check every authored property occurrence, including values superseded later in the body.
  const props = (node.custom as { props?: ViewAstNode[] } | undefined)?.props ?? [];
  for (const prop of props) {
    const values = activatedStepProperty(prop);
    if (values) {
      checkViewStep(view, { source: left, target: right, ...values }, resolver, workspace, field, new Set(Object.keys(values)));
    }
  }
  return right;
}

function activatedStepProperty(prop: ViewAstNode): Partial<ViewStepSpec> | undefined {
  if (prop.$type === 'RelationNavigateToProperty') {
    const value = prop.value as { view?: { $refText?: string } } | undefined;
    return { navigateTo: value?.view?.$refText ?? '' };
  }
  if (prop.$type === 'RelationStringProperty' || prop.$type === 'NotesProperty' || prop.$type === 'NotationProperty') {
    const value = readMarkdownOrString(prop);
    return { [String(prop.key)]: value?.markdown !== undefined ? { md: value.markdown } : value?.text };
  }
  return readKindRelationshipStyle([prop]);
}

/**
 * The top-level boundary `path` (`[i]`, `[n]` to append) as an insertion,
 * skipping the statements in `moved`: a boundary at a statement that leaves
 * goes before the next one that stays.
 */
export function topLevelInsertion(
  view: ViewDeclaration,
  path: readonly number[] | undefined,
  moved: ReadonlySet<ViewStepStatementEntry>,
  field: string,
): StepInsertion {
  const insertion = stepInsertion(view, path, field);
  if (insertion.parallel) throw new InvalidWriteError(field, `${JSON.stringify(path)}: expected a top-level boundary [i]`);
  if (!insertion.before) return insertion;
  const from = view.steps.indexOf(insertion.before);
  const next = view.steps.slice(from).find((s) => !moved.has(s));
  return next ? { before: next } : {};
}

/** Whether moving the statement at `from` to the boundary `to` leaves it where it is. */
export function isOwnBoundary(from: readonly number[], to: readonly number[]): boolean {
  if (from.length !== to.length) return false;
  const index = from.at(-1)!;
  return from.slice(0, -1).every((part, i) => part === to[i]) && (to.at(-1) === index || to.at(-1) === index + 1);
}
