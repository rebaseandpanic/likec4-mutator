/**
 * Rename and move of an element (lc4m-15.30 US-3): the substitution σ
 * (FR-010), the expected prefixes that pair a reference across the write
 * (the pairing rule of the plan), and the written form of a rewritten
 * reference (FR-011).
 *
 *  - **σ.**  Every FQN of the renamed or moved subtree maps to its FQN after
 *    the write; an instance written without a name takes its id from the
 *    last segment of its `instanceOf` text, so its id maps too when that
 *    segment changes (D97).  A deployment path under an instance maps its
 *    instance through the instance map and its element through the element
 *    map.  Every other target maps to itself.
 *  - **Expected prefix.**  A reference keeps its file, role and frame path
 *    across the write, with the frame descriptors that name elements
 *    (`el:`, `extend:`) mapped once the declarations are written and those
 *    that name instances (`inst:`) mapped once the `instanceOf` texts are
 *    rewritten; its text is the text written for it, or the old one.
 *  - **Written form.**  The old text when it resolves at its place to the
 *    new target; else the text with the segments that name a renamed part
 *    replaced — for a move, the segments up to the moved element written as
 *    its new path; else the full id of the new target; else none.
 *  - **Moved text.**  A moved declaration keeps its leading comments and is
 *    written at the indentation of its new place; a value LikeC4 resolves
 *    relative to the declaring file (an `icon` or a `link` starting with
 *    `./` or `../`, as LikeC4 1.60.0 tells relative paths apart) pins it to
 *    its file.
 */
import { commentRanges, multiLineTokenRanges } from '../parser/grammar.js';
import type { CatalogueEntry, CatalogueTarget, ReferenceCatalogue } from '../query/reference-catalogue.js';
import type { DeploymentIndex } from '../query/deployment-index.js';
import { carryReferenceRange, referencePrefix, type ReferenceLocation, type ReferenceRecord, type TextRange } from '../query/reference-snapshot.js';
import type { WorkspaceIndex } from '../query/workspace-index.js';
import { orderedTextEdits, sourcePayloadStart, type LineEnding, type SourceCopy, type TextEdit } from './text-edit.js';

/** The substitution σ of a rename or move (FR-010). */
export class Substitution {
  /**
   * @param elements    - Old element FQN → new FQN, for every element of the subtree
   * @param deployments - Old instance id → new id, for the instances whose id changes (D97)
   */
  constructor(
    readonly elements: ReadonlyMap<string, string>,
    readonly deployments: ReadonlyMap<string, string>,
  ) {}

  element(fqn: string): string {
    return this.elements.get(fqn) ?? fqn;
  }

  deployment(id: string): string {
    return this.deployments.get(id) ?? id;
  }

  /** σ of a reference target; a view and a global definition map to themselves. */
  target(target: CatalogueTarget): CatalogueTarget {
    if ('view' in target || 'global' in target) return target;
    if ('model' in target) return { model: this.element(target.model) };
    if (target.element !== undefined) return { deployment: this.deployment(target.deployment), element: this.element(target.element) };
    return { deployment: this.deployment(target.deployment) };
  }

  /** Whether σ changes `target`. */
  changes(target: CatalogueTarget): boolean {
    return targetKey(this.target(target)) !== targetKey(target);
  }

  /** σ of a snapshot target key (`element:…`, `deployment:…`, `deployment:…/element:…`, `view:…`). */
  key(key: string): string {
    const path = /^deployment:(.*)\/element:(.*)$/.exec(key);
    if (path) return `deployment:${this.deployment(path[1]!)}/element:${this.element(path[2]!)}`;
    if (key.startsWith('element:')) return `element:${this.element(key.slice('element:'.length))}`;
    if (key.startsWith('deployment:')) return `deployment:${this.deployment(key.slice('deployment:'.length))}`;
    return key;
  }
}

/** An instance written without a name whose id σ changes (D97). */
export interface RenamedInstance {
  id: string;
  newId: string;
  /** The node it is declared in (an `extend` body counts as the extended node) */
  parentId: string | undefined;
  /** File of its declaration */
  file: string | undefined;
  /** Offset of its declaration */
  offset: number;
}

/**
 * The element part of σ: every FQN of the subtree of `fqn` (declared in a
 * body or an `extend` block of the workspace) mapped to the same path below
 * `newFqn`.
 */
export function elementSubstitution(workspace: WorkspaceIndex, fqn: string, newFqn: string): Map<string, string> {
  const map = new Map<string, string>();
  const visit = (old: string): void => {
    map.set(old, newFqn + old.slice(fqn.length));
    for (const child of workspace.children(old)) visit(child);
  };
  visit(fqn);
  return map;
}

/**
 * The instances written without a name (`instanceOf a.b`) whose `instanceOf`
 * links into the domain of `elements` and whose id changes, because the last
 * segment of the element's FQN changes: LikeC4 names such an instance after
 * that segment (spike 05, D97).
 */
export function renamedInstances(
  catalogue: ReferenceCatalogue,
  deployments: DeploymentIndex,
  elements: ReadonlyMap<string, string>,
): RenamedInstance[] {
  const declarationOf = new Map<object, { id: string; parentId?: string; file?: string }>();
  for (const id of deployments.ids()) {
    for (const declaration of deployments.declarations(id)) declarationOf.set(declaration.node, declaration);
  }
  const renamed: RenamedInstance[] = [];
  for (const entry of catalogue.entries()) {
    if (entry.role !== 'instance-of' || entry.target === undefined || !('model' in entry.target)) continue;
    const newFqn = elements.get(entry.target.model);
    if (newFqn === undefined || lastSegment(newFqn) === lastSegment(entry.target.model)) continue;
    const instance = entry.node.$container?.$container;
    if (!instance || instance['name'] !== undefined) continue;
    const declaration = declarationOf.get(instance);
    if (!declaration) continue;
    const newName = lastSegment(newFqn);
    renamed.push({
      id: declaration.id,
      newId: declaration.parentId === undefined ? newName : `${declaration.parentId}.${newName}`,
      parentId: declaration.parentId,
      file: declaration.file,
      offset: instance.$cstNode?.offset ?? entry.offset,
    });
  }
  return renamed;
}

/** How far a write has got, for the expected prefix of a reference (see {@link expectedPrefix}). */
export interface PairingStage {
  sigma: Substitution;
  /** The declarations are written: frames that name elements (`el:`, `extend:`) are σ-mapped */
  declarations: boolean;
  /** The `instanceOf` texts are rewritten: frames that name instances (`inst:`) are σ-mapped */
  instances: boolean;
  /** The text written for a reference so far, by its record before the write */
  texts: ReadonlyMap<ReferenceRecord, string>;
  /**
   * The references written in moved declaration text, with the file and
   * the frames they have at their new place (read from the state the
   * declaration was written to)
   */
  moved?: ReadonlyMap<ReferenceRecord, { file: string; frames: readonly string[]; text: string }>;
}

/**
 * The prefix a reference of the snapshot before the write is expected to
 * have at `stage` (the pairing rule): its file, its frames with the
 * descriptors `stage` maps, its role and its text as written by then.
 */
export function expectedPrefix(record: ReferenceRecord, stage: PairingStage): string {
  const moved = stage.moved?.get(record);
  if (moved) return referencePrefix(moved.file, moved.frames, record.role, stage.texts.get(record) ?? moved.text);
  const frames = record.frames.map((frame) => {
    const hash = frame.lastIndexOf('#');
    const descriptor = frame.slice(0, hash);
    const colon = descriptor.indexOf(':');
    if (colon === -1) return frame;
    const kind = descriptor.slice(0, colon);
    const value = descriptor.slice(colon + 1);
    if ((kind === 'el' || kind === 'extend') && stage.declarations) return `${kind}:${stage.sigma.element(value)}${frame.slice(hash)}`;
    if (kind === 'inst' && stage.instances) return `inst:${stage.sigma.deployment(value)}${frame.slice(hash)}`;
    return frame;
  });
  return referencePrefix(record.file, frames, record.role, stage.texts.get(record) ?? record.text);
}

/** One segment of a written reference chain. */
export interface WrittenSegment {
  name: string;
  /** Range of the segment's name token in its file */
  offset: number;
  end: number;
}

/** The segments of the reference chain whose topmost node is `node`, outermost first. */
export function writtenSegments(node: CatalogueEntry['node']): WrittenSegment[] {
  const property = node.$type === 'StrictFqnElementRef' ? 'el' : 'value';
  const segments: WrittenSegment[] = [];
  for (let step: CatalogueEntry['node'] | undefined = node; step; step = step['parent'] as CatalogueEntry['node'] | undefined) {
    const ref = step[property] as { $refText?: string; $refNode?: { offset: number; end: number } } | undefined;
    if (!ref?.$refText || !ref.$refNode) return [];
    segments.push({ name: ref.$refText, offset: ref.$refNode.offset, end: ref.$refNode.end });
  }
  return segments.reverse();
}

/** The text written for a reference and the edits that write it into its file. */
export interface WrittenForm {
  text: string;
  /** Edits of the reference's file; empty when the text is kept */
  edits: TextEdit[];
}

/**
 * The written form of a reference whose target σ changes, or that a move
 * carries to another place (FR-011): the text it has at `current` (its place
 * in the state being rewritten) when that resolves there to σ of its old
 * target; else that text with the segments that name a renamed or moved
 * part replaced, a segment naming a part when the text up to it resolves, at
 * the reference's place before the write, to an element or instance σ
 * changes — by its new name when σ changes its last segment (a rename),
 * else, with the segments before it, by the full id of its image (a move);
 * else the full id of the new target; undefined when none of them resolves
 * there.
 *
 * @param before  - The reference in the catalogue before the write
 * @param current - The same reference in `currentCatalogue`
 * @param fullOf  - The full id of σ of a target before the write ({@link fullText})
 */
export function writtenForm(
  before: CatalogueEntry,
  beforeCatalogue: ReferenceCatalogue,
  current: CatalogueEntry,
  currentCatalogue: ReferenceCatalogue,
  sigma: Substitution,
  fullOf: (target: CatalogueTarget) => string,
  matchesDeclaration?: (location: ReferenceLocation | undefined) => boolean,
  keepScopedDeploymentPrefix = false,
): WrittenForm | undefined {
  const expected = targetKey(sigma.target(before.target!));
  const resolves = (text: string): boolean => {
    const written = matchesDeclaration !== undefined && text === current.text;
    const target = written ? current.target : currentCatalogue.resolveAt(current.place, text);
    if (target === undefined || targetKey(target) !== expected) return false;
    if (!matchesDeclaration) return true;
    const declaration = (written ? current.declaration : undefined) ?? currentCatalogue.declarationAt(current.place, text, target);
    return matchesDeclaration(declaration);
  };
  if (resolves(current.text)) return { text: current.text, edits: [] };

  const segments = writtenSegments(before.node);
  const written = writtenSegments(current.node);
  if (segments.length > 0 && written.length === segments.length) {
    const names = segments.map((segment) => segment.name);
    const prefixes = names.map((_, i) => beforeCatalogue.resolveAt(before.place, names.slice(0, i + 1).join('.')));
    const replaced = names.map((name, i) => {
      const prefix = prefixes[i];
      const id = prefix === undefined ? undefined : namedId(prefix);
      if (id === undefined) return name;
      const mapped = 'deployment' in prefix! && prefix.element === undefined ? sigma.deployment(id) : sigma.element(id);
      return lastSegment(mapped) === lastSegment(id) ? name : lastSegment(mapped);
    });
    if (replaced.some((name, i) => name !== names[i])) {
      if (resolves(replaced.join('.'))) {
        return {
          text: replaced.join('.'),
          edits: written.flatMap((segment, i) =>
            replaced[i] === names[i] ? [] : [{ offset: segment.offset, end: segment.end, newText: replaced[i]! }],
          ),
        };
      }
    } else {
      // A move: the first segment whose prefix σ changes is written, with those before it, as its new path.
      const moved = prefixes.findIndex((prefix) => prefix !== undefined && sigma.changes(prefix));
      if (moved !== -1) {
        const prefix = prefixes[moved]!;
        const head = fullOf(prefix);
        const text = [head, ...names.slice(moved + 1)].join('.');
        if (resolves(text)) {
          return { text, edits: [{ offset: written[0]!.offset, end: written[moved]!.end, newText: head }] };
        }
        if (keepScopedDeploymentPrefix && 'deployment' in prefix && prefix.element !== undefined) {
          const instance = prefixes.findIndex(hop => hop && 'deployment' in hop &&
            hop.deployment === prefix.deployment && hop.element === undefined);
          const fullInstance = sigma.deployment(prefix.deployment) + '.';
          if (instance >= 0 && instance < moved && head.startsWith(fullInstance)) {
            // Keep the written route to the instance in the authored scope.
            // The staged write still has to prove the full physical path.
            const suffix = head.slice(fullInstance.length);
            const scoped = [...names.slice(0, instance + 1), suffix, ...names.slice(moved + 1)].join('.');
            if (resolves(scoped)) {
              return { text: scoped, edits: [{ offset: written[instance + 1]!.offset, end: written[moved]!.end, newText: suffix }] };
            }
          }
        }
      }
    }
  }
  const full = fullOf(before.target!);
  if (full !== current.text && resolves(full)) {
    return { text: full, edits: [{ offset: current.offset, end: current.end, newText: full }] };
  }
  return undefined;
}

/**
 * The full id of σ of `target` as a reference text: an element's FQN, a
 * node's or instance's id, or for a path under an instance the instance's
 * id followed by the path from the instance's element down to the element.
 *
 * @param instanceElement - The element an instance deploys, by its id before the write
 */
export function fullText(
  target: CatalogueTarget,
  sigma: Substitution,
  instanceElement: (id: string) => string | undefined,
): string {
  if ('view' in target) return target.view;
  if ('global' in target) return target.global.name;
  if ('model' in target) return sigma.element(target.model);
  if (target.element === undefined) return sigma.deployment(target.deployment);
  const element = sigma.element(target.element);
  const deployed = instanceElement(target.deployment);
  const base = deployed === undefined ? undefined : sigma.element(deployed);
  const below = base !== undefined && element.startsWith(`${base}.`) ? element.slice(base.length + 1) : element;
  return `${sigma.deployment(target.deployment)}.${below}`;
}

/** Identity of a reference target, for comparisons. */
export function targetKey(target: CatalogueTarget | undefined): string {
  if (target === undefined) return '';
  if ('view' in target) return `view:${target.view}`;
  if ('global' in target) return `global:${target.global.namespace}:${target.global.name}`;
  if ('model' in target) return `element:${target.model}`;
  return target.element !== undefined ? `deployment:${target.deployment}/element:${target.element}` : `deployment:${target.deployment}`;
}

/** The element or deployment id a resolved reference names by its last segment. */
function namedId(target: CatalogueTarget): string | undefined {
  if ('view' in target || 'global' in target) return undefined;
  if ('model' in target) return target.model;
  return target.element ?? target.deployment;
}

function lastSegment(id: string): string {
  return id.slice(id.lastIndexOf('.') + 1);
}

/** A value of a declaration that LikeC4 resolves relative to the declaring file. */
export interface RelativeValue {
  kind: 'icon' | 'link';
  value: string;
  /** Offset of the property in its file */
  offset: number;
}

/**
 * The `icon` and `link` values below `node` (the declaration and its whole
 * body, nested declarations and relationships included) that start with
 * `./` or `../`: LikeC4 resolves them against the declaring document
 * (`ufo.isRelative` in its model parser and link provider), so they would
 * point elsewhere from another file (D85, D99).
 */
export function relativeValues(node: object): RelativeValue[] {
  const found: RelativeValue[] = [];
  const visit = (item: { $type?: string; $cstNode?: { offset: number }; [k: string]: unknown }): void => {
    const value = item['value'];
    if ((item.$type === 'IconProperty' || item.$type === 'LinkProperty') && typeof value === 'string' && /^\.\.?\//.test(value)) {
      found.push({ kind: item.$type === 'IconProperty' ? 'icon' : 'link', value, offset: item.$cstNode?.offset ?? 0 });
    }
    for (const [key, child] of Object.entries(item)) {
      if (key.startsWith('$')) continue;
      for (const next of Array.isArray(child) ? child : [child]) {
        if (next && typeof next === 'object' && !('$refText' in next) && typeof (next as { $type?: unknown }).$type === 'string') visit(next as typeof item);
      }
    }
  };
  visit(node as Parameters<typeof visit>[0]);
  return found;
}

/** The text of a declaration that a move carries, and the range of its file it is cut from. */
export interface DeclarationText {
  /**
   * The lines, line breaks as `\n`, with the declaration's own indentation
   * removed — except the lines that start inside a multi-line string, which
   * are part of its value and are kept as written
   */
  text: string;
  /** Indices of the lines of `text` that start inside a multi-line string */
  verbatim: readonly number[];
  /** The original source range of each carried line, after removing its indentation. */
  lines: readonly TextRange[];
  /** Start of the cut: the first leading comment, else the declaration */
  offset: number;
  /** End of the cut: after a comment that ends the declaration's last line, else the declaration's end */
  end: number;
}

/**
 * The text a move carries for the declaration at `[offset, end)` of
 * `fullText`: with the comments directly above it and a comment ending its
 * last line, when it stands on lines of its own; the declaration alone when
 * it shares a line with other code.  A comment above belongs to it when it
 * is a comment of LikeC4's lexer that stands on lines of its own (nothing
 * but indentation before it on its first line) and only a line break and
 * indentation separate it from the declaration or from the next such
 * comment — no blank line, no code.
 */
export function declarationText(fullText: string, offset: number, end: number, includeInlineTail = false): DeclarationText {
  const lineStart = (at: number): number => fullText.lastIndexOf('\n', at - 1) + 1;
  const declarationLine = lineStart(offset);
  const nextBreak = fullText.indexOf('\n', end);
  const lineEnd = nextBreak === -1 ? fullText.length : nextBreak;
  const trailing = /^[ \t]*(\/\/[^\r\n]*|\/\*[^\r\n]*?\*\/[ \t]*)?\r?$/.exec(fullText.slice(end, lineEnd));
  const lineIndent = /^[ \t]*/.exec(fullText.slice(declarationLine))![0];
  const cutEnd = trailing?.[1] ? end + fullText.slice(end, lineEnd).replace(/\r$/, '').length : end;
  if (!/^[ \t]*$/.test(fullText.slice(declarationLine, offset)) || !trailing) {
    const last = includeInlineTail ? cutEnd : end;
    return { ...carriedLines(fullText, offset, last, lineIndent), offset, end: last };
  }
  const first = lineStart(leadingCommentStart(fullText, commentRanges(fullText), offset));
  return { ...carriedLines(fullText, first, cutEnd, lineIndent), offset: first + /^[ \t]*/.exec(fullText.slice(first))![0].length, end: cutEnd };
}

/** First lexical comment starting at or beyond the given position, in source order. */
function commentIndex(comments: readonly TextRange[], offset: number): number {
  let low = 0;
  let high = comments.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (comments[mid]!.offset < offset) low = mid + 1;
    else high = mid;
  }
  return low;
}

function leadingCommentStart(text: string, comments: readonly TextRange[], offset: number): number {
  let start = offset;
  for (let i = commentIndex(comments, offset) - 1; i >= 0; i--) {
    const comment = comments[i]!;
    if (comment.end > start || !/^[ \t]*\r?\n[ \t]*$/.test(text.slice(comment.end, start))) break;
    const lineStart = text.lastIndexOf('\n', comment.offset - 1) + 1;
    if (!/^[ \t]*$/.test(text.slice(lineStart, comment.offset))) break;
    start = comment.offset;
  }
  return start;
}

/**
 * The lines of `fullText` from `from` to `to`, line breaks as `\n`, each
 * without up to `indent` of its leading indentation — except the lines that
 * start inside a multi-line token of LikeC4's lexer (a multi-line string),
 * which are part of its value and are kept as written (`verbatim`).
 */
export function carriedLines(fullText: string, from: number, to: number, indent: string): Pick<DeclarationText, 'text' | 'verbatim' | 'lines'> {
  const strings = multiLineTokenRanges(fullText);
  const verbatim: number[] = [];
  const lines: TextRange[] = [];
  let at = from;
  const text = fullText
    .slice(from, to)
    .split('\n')
    .map((line, i) => {
      const lineOffset = at;
      at += line.length + 1;
      const written = line.replace(/\r$/, '');
      if (strings.some((range) => range.offset < lineOffset && lineOffset < range.end)) {
        verbatim.push(i);
        lines.push({ offset: lineOffset, end: lineOffset + written.length });
        return written;
      }
      const own = /^[ \t]*/.exec(written)![0];
      const removed = Math.min(own.length, indent.length);
      lines.push({ offset: lineOffset + removed, end: lineOffset + written.length });
      return written.slice(removed);
    })
    .join('\n');
  return { text, verbatim, lines };
}

/**
 * `text` (lines without their indentation) indented with `indent`; blank
 * lines stay empty, and the lines of `verbatim` (inside a multi-line string)
 * are kept as they are.
 */
export function indented(text: string, indent: string, verbatim: readonly number[] = []): string {
  return text
    .split('\n')
    .map((line, i) => (verbatim.includes(i) ? line : line.trim() === '' ? '' : indent + line))
    .join('\n');
}

/** Render an authored move and keep the original token locations relative to the insertion. */
export function renderMovedDeclaration(declaration: DeclarationText, indent: string, eol: LineEnding, sourceText?: string): {
  text: string;
  carry: (range: TextRange) => TextRange | undefined;
} {
  const copies: SourceCopy[] = [];
  const rendered = declaration.text.split('\n');
  let offset = 0;
  const text = rendered.map((line, index) => {
    const source = declaration.lines[index]!;
    const verbatim = declaration.verbatim.includes(index);
    const keep = verbatim || line.trim() !== '';
    const prefix = keep && !verbatim ? indent : '';
    const body = keep ? line : '';
    if (body.length > 0) copies.push({ ...source, at: offset + prefix.length });
    // A line break before a continuation line belongs to the literal itself.
    let ending: string = index === rendered.length - 1 ? '' : eol;
    if (sourceText !== undefined && declaration.verbatim.includes(index + 1)) {
      ending = sourceText.startsWith('\r\n', source.end) ? '\r\n' : '\n';
    }
    offset += prefix.length + body.length + ending.length;
    return prefix + body + ending;
  }).join('');
  const carry = (range: TextRange): TextRange | undefined => {
    const whole = carryReferenceRange(range, copies);
    if (whole) return whole;
    // A dotted reference can span lines. Its token endpoints survive changes to indentation.
    if (range.offset >= range.end) return undefined;
    const first = carryReferenceRange({ offset: range.offset, end: range.offset + 1 }, copies);
    const last = carryReferenceRange({ offset: range.end - 1, end: range.end }, copies);
    return first && last && first.offset < last.end ? { offset: first.offset, end: last.end } : undefined;
  };
  return { text, carry };
}

/** Follow a reference through the edits deliberately changing its spelling. */
export function carryRewrittenReference(range: TextRange, edits: readonly TextEdit[], copies: readonly SourceCopy[]): TextRange | undefined {
  const copied = carryReferenceRange(range, copies);
  if (copied) return copied;
  let before = 0;
  let inside = 0;
  for (const edit of orderedTextEdits(edits)) {
    const delta = edit.newText.length - (edit.end - edit.offset);
    if (edit.end <= range.offset) before += delta;
    else if (edit.offset >= range.end) break;
    else if (edit.offset >= range.offset && edit.end <= range.end) inside += delta;
    else return undefined;
  }
  return { offset: range.offset + before, end: range.end + before + inside };
}

/**
 * The removal of `constructs` — ranges of `fullText`, each one construct a
 * write removes (a block, a style block, a color property with its `;`, the
 * color part of a tag declaration) — with their own comments (rule П3, the
 * rule of a moved declaration), as one set of non-overlapping edits.
 *
 * **Owned range of a construct.**  The construct and:
 *
 *  1. every comment inside it — always;
 *  2. when it stands on lines of its own (only indentation left of its
 *     first character on its first line, only whitespace and at most one
 *     comment of LikeC4's lexer right of its last character on its last
 *     line): also that comment and the comments on whole lines directly
 *     above it, with no blank line and no code between them and the
 *     construct ({@link declarationText});
 *  3. when it shares its first line with code on the left or its last line
 *     with code on the right (two comments, or code between comments, on
 *     the right count as code): only the comments inside it.
 *
 * A UTF-8 signature at the start of the file counts as nothing.  Every
 * other comment is kept byte for byte (ИНВ-5).
 *
 * **Cuts.**  Owned ranges that overlap, touch or are separated only by
 * spaces and tabs are cut as one.  A cut of whole lines deletes the lines;
 * whole-line cuts separated only by blank lines are cut as one, and a blank
 * line directly above and directly below the cut is not doubled (the one
 * below goes; at the start of the file the one below, at its end the one
 * above).  Any other cut takes the spaces and tabs between it and its
 * neighbours on the line once — never those that touch a `fixed` range —
 * and leaves one space where its neighbours would otherwise join.  The
 * edits only delete text or write one space, so line endings and encoding
 * are kept (ИНВ-6).
 *
 * @param constructs - The ranges of the removed constructs (CST ranges)
 * @param fixed      - Ranges of the other edits of the same write in this file, which the cuts leave alone
 * @returns The edits, sorted by offset, and the owned range of each construct on `fullText`, in the order given
 */
export function ownedRemovalEdits(
  fullText: string,
  constructs: readonly TextRange[],
  fixed: readonly TextRange[] = [],
): { edits: TextEdit[]; owned: TextRange[] } {
  const payloadStart = sourcePayloadStart(fullText);
  // The signature as a space keeps every offset and reads as indentation.
  const text = payloadStart > 0 ? ' ' + fullText.slice(payloadStart) : fullText;
  const comments = commentRanges(text);
  const lines = new LineScan(text, payloadStart);
  const owned = constructs.map((construct) => ownedRange(text, comments, lines, construct));

  const cuts: Array<TextRange & { wholeLines: boolean }> = [];
  for (const range of [...owned].sort((a, b) => a.offset - b.offset || a.end - b.end)) {
    const last = cuts.at(-1);
    if (last && /^[ \t]*$/.test(text.slice(last.end, Math.max(last.end, range.offset)))) {
      last.end = Math.max(last.end, range.end);
    } else {
      cuts.push({ ...range, wholeLines: false });
    }
  }
  for (const cut of cuts) {
    cut.wholeLines = /^[ \t]*$/.test(text.slice(lines.start(cut.offset), cut.offset)) && /^[ \t]*$/.test(text.slice(cut.end, lines.contentEnd(cut.end)));
  }

  const edits: TextEdit[] = [];
  let lineCut: TextRange | undefined;
  const flush = (): void => {
    if (lineCut) edits.push({ ...blankLineRule(text, lines, lineCut, fixed), newText: '' });
    lineCut = undefined;
  };
  for (const cut of cuts) {
    if (!cut.wholeLines) {
      flush();
      edits.push(inlineCut(text, lines, cut, fixed));
      continue;
    }
    const range = wholeLineRange(text, lines, cut);
    if (lineCut && /^[ \t\r\n]*$/.test(text.slice(lineCut.end, range.offset))) {
      lineCut.end = range.end;
    } else {
      flush();
      lineCut = range;
    }
  }
  flush();
  edits.sort((a, b) => a.offset - b.offset);
  for (const edit of edits) {
    if (fixed.some((range) => edit.offset < range.end && range.offset < edit.end)) {
      throw new Error(`internal: the removal [${edit.offset}, ${edit.end}) overlaps another edit of the same write`);
    }
  }
  return { edits, owned };
}

/** Line boundaries of a text whose payload starts at `payloadStart`. */
class LineScan {
  constructor(
    private readonly text: string,
    private readonly payloadStart: number,
  ) {}

  /** Start of the line holding `at`. */
  start(at: number): number {
    return Math.max(this.payloadStart, this.text.lastIndexOf('\n', at - 1) + 1);
  }

  /** Offset of the line break ending the line holding `at`; the text length on the last line. */
  breakAt(at: number): number {
    const next = this.text.indexOf('\n', at);
    return next === -1 ? this.text.length : next;
  }

  /** End of the content of the line holding `at`, before its `\r\n` or `\n`. */
  contentEnd(at: number): number {
    const lineBreak = this.breakAt(at);
    return lineBreak > at && this.text[lineBreak - 1] === '\r' && lineBreak < this.text.length ? lineBreak - 1 : lineBreak;
  }

  /** Whether the line from `start` (a line start) to its line break holds only spaces and tabs. */
  blank(start: number): boolean {
    return /^[ \t]*\r?$/.test(this.text.slice(start, this.breakAt(start)));
  }
}

/** The owned range of `construct` (case 1–3 of {@link ownedRemovalEdits}). */
function ownedRange(text: string, comments: readonly TextRange[], lines: LineScan, construct: TextRange): TextRange {
  const { offset, end } = construct;
  if (!/^[ \t]*$/.test(text.slice(lines.start(offset), offset))) return { offset, end };
  const lineEnd = lines.contentEnd(end);
  const comment = comments[commentIndex(comments, end)];
  let last = end;
  if (comment && comment.offset < lineEnd) {
    if (comment.end > lineEnd || !/^[ \t]*$/.test(text.slice(end, comment.offset))) return { offset, end };
    last = comment.end;
  }
  if (!/^[ \t]*$/.test(text.slice(last, lineEnd))) return { offset, end };
  return { offset: leadingCommentStart(text, comments, offset), end: last };
}

/** The whole lines of a cut, with their line breaks. */
function wholeLineRange(text: string, lines: LineScan, cut: TextRange): TextRange {
  const start = lines.start(cut.offset);
  const lineBreak = lines.breakAt(cut.end);
  if (lineBreak < text.length) return { offset: start, end: lineBreak + 1 };
  // The last line has no line break: the one ending the line above goes instead.
  if (start === lines.start(0)) return { offset: start, end: text.length };
  const previousBreak = start - 1;
  return { offset: text[previousBreak - 1] === '\r' ? previousBreak - 1 : previousBreak, end: text.length };
}

/** A whole-line cut, widened by one blank line so that no blank line is doubled. */
function blankLineRule(text: string, lines: LineScan, cut: TextRange, fixed: readonly TextRange[]): TextRange {
  const free = (range: TextRange): boolean => !fixed.some((other) => range.offset < other.end && other.offset < range.end);
  const atStart = cut.offset === lines.start(0);
  const atEnd = cut.end === text.length;
  const above = atStart || text[cut.offset - 1] !== '\n' ? undefined : lines.start(cut.offset - 1);
  const blankAbove = above !== undefined && lines.blank(above);
  const blankBelow = !atEnd && text[cut.end - 1] === '\n' && lines.blank(cut.end);
  if (blankBelow && (blankAbove || atStart)) {
    const lineBreak = lines.breakAt(cut.end);
    const below = { offset: cut.end, end: lineBreak < text.length ? lineBreak + 1 : text.length };
    if (free(below)) return { offset: cut.offset, end: below.end };
  } else if (blankAbove && atEnd && !blankBelow) {
    const widened = { offset: above!, end: cut.offset };
    if (free(widened)) return { offset: above!, end: cut.end };
  }
  return cut;
}

/** A cut that shares a line with code: the spaces and tabs around it taken once, a space kept where needed. */
function inlineCut(text: string, lines: LineScan, cut: TextRange, fixed: readonly TextRange[]): TextEdit {
  const touches = (from: number, to: number): boolean => fixed.some((range) => from <= range.end && range.offset <= to);
  const lineStart = lines.start(cut.offset);
  const lineEnd = lines.contentEnd(cut.end);
  let left = cut.offset;
  while (left > lineStart && (text[left - 1] === ' ' || text[left - 1] === '\t')) left--;
  let right = cut.end;
  while (right < lineEnd && (text[right] === ' ' || text[right] === '\t')) right++;
  const leftGap = left > lineStart && left < cut.offset && !touches(left, cut.offset);
  const rightGap = right > cut.end && !touches(cut.end, right);
  let start = cut.offset;
  let stop = cut.end;
  if (right === lineEnd) {
    // Only spaces follow on the line: they go, and so does the gap on the left.
    if (rightGap) stop = right;
    if (leftGap) start = left;
  } else if (rightGap) {
    stop = right;
  } else if (leftGap) {
    start = left;
  }
  const before = text[start - 1];
  const after = stop < text.length ? text[stop] : undefined;
  const join = start > lines.start(0) && before !== undefined && after !== undefined && !/\s/.test(before) && !/\s/.test(after);
  return { offset: start, end: stop, newText: join ? ' ' : '' };
}
