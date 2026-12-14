import type { MetadataMap, MetadataScalar } from '../mutator/metadata-ops.js';
/**
 * `extend a -> b { ... }` blocks (`ExtendRelation`) and how LikeC4 1.60.0
 * applies them to relationships (language-server `relationFingerprint`,
 * `ModelParser.parseExtendRelation` and the relation step of
 * `buildModelData`).
 *
 * A block applies to every relationship with the same fingerprint: source
 * and target FQN, kind (`default` when none), title and direction — the
 * endpoints of a bidirectional relationship are compared in either order.
 */
import { readContribution, type Decorations, type LinkValue } from './extend-merge.js';
import type { ParsedDocument, ParseError } from '../parser/types.js';
import type { RelatedConstruct } from '../mutator/write-checks.js';
import { splitImportedFqn } from './fqn.js';
import { markdownAsString, readMarkdownOrString, removeIndent } from './likec4-text.js';
import { relationKind, type RelationNodeLike } from './relation-node.js';
import { recoveryTokens } from './unmodelled.js';
import type { AuthoredRelationshipHeader, WorkspaceIndex } from './workspace-index.js';
import type { ReferenceLocation } from './reference-snapshot.js';

/** Source range of an AST node, as Langium's CST node exposes it. */
interface CstRange {
  offset: number;
  end: number;
  text?: string;
  range?: { start?: { line?: number; character?: number } };
}

/**
 * Structural view of an `extend a -> b 'title' { ... }` AST node
 * (`ExtendRelation`), as far as the library reads it.  It only occurs
 * directly in a `model` block.
 */
export interface ExtendRelationNode {
  $type: 'ExtendRelation';
  $cstNode?: CstRange;
  /** Reference to the source element (`FqnRef`) */
  source?: unknown;
  /** Reference to the target element (`FqnRef`) */
  target?: unknown;
  /** Kind written as `-[kind]->` */
  kind?: { $refText?: string };
  /** Kind written as `.kind` */
  dotKind?: { kind?: { $refText?: string } };
  /** Title as written */
  title?: string;
  /** True for `<->` */
  isBidirectional?: boolean;
  /** The block body: tags and properties (links, metadata) */
  body?: {
    $cstNode?: CstRange;
    tags?: unknown;
    props?: Array<{
      $type?: string;
      $cstNode?: CstRange;
      key?: string;
      value?: unknown;
      props?: unknown[];
    }>;
  };
}

/** What identifies the relationships an `extend` block applies to. */
export interface RelationIdentity {
  /** Absolute FQN of the source */
  sourceFqn: string;
  /** Absolute FQN of the target */
  targetFqn: string;
  /** Relationship kind; undefined for none */
  kind?: string;
  /** Title as LikeC4 compares it (dedented and trimmed); '' for none */
  title: string;
  /** True for a bidirectional relationship */
  isBidirectional: boolean;
}

/**
 * Port of `relationFingerprint`: a key equal for a relationship and every
 * `extend` block that applies to it.
 */
export function relationFingerprint(id: RelationIdentity): string {
  let source = id.sourceFqn;
  let target = id.targetFqn;
  if (id.isBidirectional && target < source) [source, target] = [target, source];
  return JSON.stringify([source, target, id.kind ?? 'default', id.title, id.isBidirectional]);
}

/** Minimal structural view of a `Relation` node, for its title. */
interface RelationTitleSource {
  title?: string;
  body?: { props?: unknown[] };
}

/**
 * Title of a relationship as LikeC4 compares it before the kind's
 * specification is consulted (`parseBaseProps`): the title written after the
 * target, otherwise the body's `title` property (the last one), dedented and
 * trimmed; '' when there is none.
 */
export function relationTitle(node: RelationTitleSource): string {
  return node.title !== undefined ? removeIndent(node.title) : declaredRelationTitle(node) ?? '';
}

/** Exact inline title or normalized title of the last written body occurrence. */
export function declaredRelationTitle(node: RelationTitleSource): string | undefined {
  if (node.title !== undefined) return node.title;
  let bodyTitle: ReturnType<typeof readMarkdownOrString>;
  for (const raw of node.body?.props ?? []) {
    const prop = raw as { $type?: string; key?: string };
    if (prop.$type === 'RelationStringProperty' && prop.key === 'title') bodyTitle = readMarkdownOrString(raw);
  }
  return markdownAsString(bodyTitle);
}

/**
 * Identity of a relationship whose endpoints are resolved (the title before
 * the kind's specification is consulted, see
 * `WorkspaceIndex.effectiveIdentity`).
 */
export function relationIdentity(relation: { sourceFqn: string; targetFqn: string; node: unknown }): RelationIdentity {
  const node = relation.node as RelationNodeLike & RelationTitleSource & { isBidirectional?: boolean };
  return {
    sourceFqn: relation.sourceFqn,
    targetFqn: relation.targetFqn,
    kind: relationKind(node),
    title: relationTitle(node),
    isBidirectional: node.isBidirectional === true,
  };
}

interface MatchNode extends RelationNodeLike, RelationTitleSource {
  $cstNode?: CstRange;
  isBidirectional?: boolean;
  body?: { $cstNode?: CstRange; props?: unknown[] };
}

type EvidenceToken = ReturnType<typeof recoveryTokens>[number];
type ResolvedEndpoint = NonNullable<AuthoredRelationshipHeader['source']>;

export interface AuthoredRelationshipMember extends Omit<AuthoredRelationshipHeader, 'node'> {
  file: string;
  node: MatchNode;
}

export type AuthoredRelationshipMatches =
  | { complete: true; members: readonly AuthoredRelationshipMember[] }
  | { complete: false; related: readonly RelatedConstruct[] };

/** Keep all authored sites while comparing the same inputs as the effective read index. */
export class AuthoredRelationshipIndex {
  private readonly headers: AuthoredRelationshipMember[];
  private readonly damage = new Map<string, EvidenceToken[]>();
  private readonly diagnostics = new Map<string, readonly ParseError[]>();

  constructor(
    private readonly workspace: WorkspaceIndex,
    documents: ReadonlyMap<string, ParsedDocument>,
    resolverFor: (document: ParsedDocument) => { authoredRelationships(): AuthoredRelationshipHeader[] },
  ) {
    this.headers = [...documents].flatMap(([file, document]) => {
      if (document.errors.length > 0) {
        this.damage.set(file, recoveryTokens(document));
        this.diagnostics.set(file, document.errors);
      }
      return resolverFor(document).authoredRelationships().map(header => ({ ...header, file, node: header.node as MatchNode }));
    });
  }

  /** Match contributing blocks, optionally considering only blocks in the write's selected file. */
  extensions(file: string, node: object, selectedFile?: string): AuthoredRelationshipMatches {
    return this.matches(file, node, true, selectedFile);
  }

  /** Match every authored receiver of this extension in the loaded project. */
  recipients(file: string, node: object): AuthoredRelationshipMatches {
    return this.matches(file, node, false);
  }

  extensionAt(file: string, range: { offset: number; end: number }): AuthoredRelationshipMember | undefined {
    const found = this.headers.filter(member => member.extension && member.file === file &&
      member.node.$cstNode?.offset === range.offset && member.node.$cstNode.end === range.end);
    return found.length === 1 ? found[0] : undefined;
  }

  extensionsInFile(file: string): readonly AuthoredRelationshipMember[] {
    return this.headers.filter(member => member.extension && member.file === file);
  }

  relationshipAt(location: ReferenceLocation): AuthoredRelationshipMember | undefined {
    const matches = this.headers.filter(member => !member.extension && member.file === location.file &&
      member.node.$cstNode?.offset === location.range.offset);
    return matches.length === 1 ? matches[0] : undefined;
  }

  relationshipsInFile(file: string): AuthoredRelationshipMember[] {
    return this.headers.filter(member => !member.extension && member.file === file);
  }

  /** Validator uses parsed titles; the builder uses effective titles and drops ineligible endpoints. */
  nativeApplicability(block: AuthoredRelationshipMember) {
    const identity = this.identity(block);
    const fingerprint = relationFingerprint(identity.value);
    const contribution = readContribution(block.node.body);
    const contributes = Object.keys(contribution).length !== 0;
    let warning = true;
    const receivers: AuthoredRelationshipMember[] = [];
    for (const candidate of this.headers) {
      if (candidate.extension || !candidate.source || !candidate.target) continue;
      const raw = relationIdentity({ sourceFqn: candidate.source.fqn, targetFqn: candidate.target.fqn, node: candidate.node });
      const parsed = this.workspace.resolvedKindIdentity(raw);
      if (relationFingerprint(parsed) === fingerprint && this.identity(candidate).related.length === 0) warning = false;
      if (contributes && relationFingerprint(this.workspace.effectiveIdentity(raw)) === fingerprint &&
          this.workspace.hasNativeRelationEndpoint(raw.sourceFqn) && this.workspace.hasNativeRelationEndpoint(raw.targetFqn)) {
        receivers.push(candidate);
      }
    }
    return { warning, contributes, receivers };
  }

  /** Empty contributions, including blocks with only unresolved tags, have no native receivers. */
  effectiveReceivers(block: AuthoredRelationshipMember): readonly AuthoredRelationshipMember[] {
    const { tags, links, metadata } = readContribution(block.node.body);
    if (!links && !metadata && !tags?.some(tag => this.workspace.hasTag(tag))) return [];
    return this.nativeApplicability(block).receivers;
  }

  extensionsAffectedByRemoval(file: string, range: { offset: number; end: number }, owned: ReadonlySet<string>): AuthoredRelationshipMember[] {
    const inside = (member: AuthoredRelationshipMember): boolean => {
      const cst = member.node.$cstNode;
      return member.file === file && cst !== undefined && cst.offset >= range.offset && cst.end <= range.end;
    };
    const removed = this.headers.filter(member => !member.extension && inside(member))
      .map(member => ({ member, identity: this.identity(member) }));
    const touches = (binding: ResolvedEndpoint | undefined, text: string): boolean =>
      binding ? owned.has(binding.fqn) : [...owned].some(fqn => endpointCouldName(text, fqn));
    return this.headers.filter(block => {
      if (!block.extension || inside(block)) return false;
      if (touches(block.source, block.sourceText) || touches(block.target, block.targetText)) return true;
      const identity = this.identity(block);
      return removed.some(candidate => {
        if (identity.related.length === 0) return couldMatch(candidate.member, candidate.identity, identity);
        if (candidate.identity.related.length === 0) return couldMatch(block, identity, candidate.identity);
        return couldOverlap(identity, candidate.identity);
      });
    });
  }

  private matches(file: string, node: object, extensions: boolean, selectedFile?: string): AuthoredRelationshipMatches {
    const requested = this.headers.find(member => member.file === file && member.node === node && member.extension !== extensions);
    if (!requested) return { complete: false, related: [] };
    const identity = this.identity(requested);
    if (identity.related.length > 0) return { complete: false, related: identity.related };
    const members: AuthoredRelationshipMember[] = [];
    const related: RelatedConstruct[] = [];
    for (const candidate of this.headers) {
      if (candidate.extension !== extensions || (selectedFile !== undefined && candidate.file !== selectedFile)) continue;
      const found = this.identity(candidate);
      if (!couldMatch(candidate, found, identity)) continue;
      if (found.related.length > 0) related.push(...found.related);
      else if (relationFingerprint(found.value) === relationFingerprint(identity.value)) members.push(candidate);
    }
    for (const [source, tokens] of this.damage) {
      if (selectedFile !== undefined && source !== selectedFile) continue;
      for (const token of unrecoveredRelationshipConnectors(tokens, extensions, identity.value)) {
        related.push(syntaxLocation(source, token));
      }
    }
    return related.length > 0 ? { complete: false, related } : { complete: true, members };
  }

  private identity(member: AuthoredRelationshipMember) {
    const { node, file, extension } = member;
    const tokens = this.damage.get(file) ?? [];
    const cst = node.$cstNode;
    const headerEnd = node.body?.$cstNode?.offset ?? cst?.end ?? 0;
    const headerDamage = cst && tokens.find(token => token.unrecovered && token.offset >= cst.offset && token.offset < headerEnd);
    const headerDiagnostic = cst && this.diagnostics.get(file)?.find(error =>
      error.offset >= cst.offset && error.offset < headerEnd && error.line > 0 && error.column > 0);
    const kind = relationKind(node);
    const title = extension ? removeIndent(node.title ?? '') : relationTitle(node);
    const titleDamage = !extension && damagedTitle(tokens, headerEnd, cst?.end ?? 0);
    const kindDamage = kind === undefined ? undefined : this.kindDamage(kind, false);
    const defaultDamage = kind === undefined || extension || title !== '' ? undefined : this.kindDamage(kind, true);
    const sourceDamage = this.endpointDamage(member.source, member.sourceText, file);
    const targetDamage = this.endpointDamage(member.target, member.targetText, file);
    const source = sourceDamage ? undefined : this.endpointDeclaration(member.source);
    const target = targetDamage ? undefined : this.endpointDeclaration(member.target);
    const raw = {
      sourceFqn: member.source?.fqn ?? member.sourceText,
      targetFqn: member.target?.fqn ?? member.targetText,
      kind,
      title,
      isBidirectional: node.isBidirectional === true,
    };
    const value = extension ? this.workspace.resolvedKindIdentity(raw) : this.workspace.effectiveIdentity(raw);
    const related: RelatedConstruct[] = [];
    if ((!source && !sourceDamage) || (!target && !targetDamage) || !cst) related.push(authoredRelationshipLocation(member));
    if (sourceDamage) related.push(sourceDamage);
    if (targetDamage) related.push(targetDamage);
    if (headerDamage) related.push(syntaxLocation(file, headerDamage));
    if (headerDiagnostic) related.push(syntaxLocation(file, headerDiagnostic));
    if (titleDamage) related.push(syntaxLocation(file, titleDamage));
    if (kindDamage) related.push(kindDamage);
    if (defaultDamage) related.push(defaultDamage);
    return {
      value,
      source,
      target,
      direction: !headerDamage && !headerDiagnostic,
      kind: !headerDamage && !headerDiagnostic && !kindDamage,
      title: !headerDamage && !headerDiagnostic && !titleDamage && !defaultDamage && (extension || title !== '' || !kindDamage),
      related,
    };
  }

  private endpointDeclaration(binding: ResolvedEndpoint | undefined) {
    if (!binding) return undefined;
    // An explicit lexical site can select an exact local declaration even
    // when another file contributes the same FQN. An implicit extend owner
    // has no declaration node and still requires a unique workspace owner.
    return this.workspace.declarationName(binding.fqn, binding.node) ?? this.workspace.declarationName(binding.fqn);
  }

  private endpointDamage(binding: ResolvedEndpoint | undefined, text: string, file: string): RelatedConstruct | undefined {
    // An unrecovered declaration in the lexical document can shadow the recovered binding.
    const names = new Set([...text.split('.'), ...(binding?.fqn.split('.') ?? [])]);
    for (const [candidateFile, tokens] of this.damage) {
      const token = tokens.find((token, index) => token.unrecovered && names.has(token.text) &&
        !scopeHas(token, NON_MODEL_SCOPES) &&
        (tokens[index + 1]?.text === '=' || tokens[index + 1]?.text === '==' ||
          tokens[index - 1]?.text === 'extend' ||
          (candidateFile === file && this.workspace.elementKind(tokens[index - 1]?.text ?? '') !== undefined)));
      if (token) return syntaxLocation(candidateFile, token);
    }
    return undefined;
  }

  private kindDamage(kind: string, needsTitle: boolean): RelatedConstruct | undefined {
    const winner = this.workspace.relationshipKind(kind)?.defaults;
    for (const [file, tokens] of this.damage) {
      if (winner?.file === file && needsTitle) {
        const { offset, end } = winner.sourceRange;
        const title = damagedTitle(tokens, offset, end);
        if (title) return syntaxLocation(file, title);
      }
      for (let index = 0; index + 1 < tokens.length; index++) {
        const keyword = tokens[index]!;
        const name = tokens[index + 1]!;
        if (keyword.text !== 'relationship' || name.text !== kind || (!keyword.unrecovered && !name.unrecovered)) continue;
        if (scopeHas(keyword, ['Model', ...NON_SPECIFICATION_SCOPES])) continue;
        if (winner && !needsTitle && !(winner.file === file && winner.sourceRange.offset === keyword.offset)) continue;
        if (winner?.file === file && keyword.offset > winner.sourceRange.offset) continue;
        if (winner?.file !== undefined && this.workspace.documentOrder(file) < this.workspace.documentOrder(winner.file)) continue;
        return syntaxLocation(file, keyword);
      }
    }
    return undefined;
  }
}

interface PartialRelationshipIdentity {
  value: RelationIdentity;
  source: EndpointDeclaration;
  target: EndpointDeclaration;
  direction: boolean;
  kind: boolean;
  title: boolean;
}

type EndpointDeclaration = ReturnType<WorkspaceIndex['declarationName']>;

function sameEndpointDeclaration(a: NonNullable<EndpointDeclaration>, b: EndpointDeclaration): boolean {
  return a.file === b?.file && a.range.offset === b.range.offset && a.range.end === b.range.end;
}

function couldMatch(candidate: AuthoredRelationshipMember, examined: PartialRelationshipIdentity, desired: PartialRelationshipIdentity): boolean {
  const have = examined.value;
  const want = desired.value;
  if ((examined.direction && have.isBidirectional !== want.isBidirectional) ||
    (examined.kind && (have.kind ?? 'default') !== (want.kind ?? 'default')) ||
    (examined.title && have.title !== want.title)) return false;
  const source = (fqn: string, location: EndpointDeclaration) => examined.source
    ? have.sourceFqn === fqn && sameEndpointDeclaration(examined.source, location) : endpointCouldName(candidate.sourceText, fqn);
  const target = (fqn: string, location: EndpointDeclaration) => examined.target
    ? have.targetFqn === fqn && sameEndpointDeclaration(examined.target, location) : endpointCouldName(candidate.targetText, fqn);
  return (source(want.sourceFqn, desired.source) && target(want.targetFqn, desired.target)) ||
    (want.isBidirectional && source(want.targetFqn, desired.target) && target(want.sourceFqn, desired.source));
}

function couldOverlap(a: PartialRelationshipIdentity, b: PartialRelationshipIdentity): boolean {
  if ((a.direction && b.direction && a.value.isBidirectional !== b.value.isBidirectional) ||
      (a.kind && b.kind && (a.value.kind ?? 'default') !== (b.value.kind ?? 'default')) ||
      (a.title && b.title && a.value.title !== b.value.title)) return false;
  const forward = (!a.source || !b.source || (a.value.sourceFqn === b.value.sourceFqn && sameEndpointDeclaration(a.source, b.source))) &&
    (!a.target || !b.target || (a.value.targetFqn === b.value.targetFqn && sameEndpointDeclaration(a.target, b.target)));
  const reversed = (!a.direction || a.value.isBidirectional) && (!b.direction || b.value.isBidirectional) &&
    (!a.source || !b.target || (a.value.sourceFqn === b.value.targetFqn && sameEndpointDeclaration(a.source, b.target))) &&
    (!a.target || !b.source || (a.value.targetFqn === b.value.sourceFqn && sameEndpointDeclaration(a.target, b.source)));
  return forward || reversed;
}

function endpointCouldName(text: string, fqn: string): boolean {
  const written = text.split('.');
  const linked = (splitImportedFqn(fqn)?.localFqn ?? fqn).split('.');
  const terminal = written.pop();
  if (terminal === undefined || terminal === '') return true;
  if (written.length === 0 && (terminal === 'this' || terminal === 'it')) return true;
  if (terminal !== linked.pop()) return false;
  // A qualification can skip levels, but each written segment must still
  // name a preceding ancestor of the same declaration.
  for (const segment of written.reverse()) {
    if (segment === 'this' || segment === 'it') return linked.length > 0;
    const index = linked.lastIndexOf(segment);
    if (index === -1) return false;
    linked.length = index;
  }
  return true;
}

function damagedTitle(tokens: readonly EvidenceToken[], from: number, to: number): EvidenceToken | undefined {
  return tokens.find((token, index) => {
    if (token.offset < from || token.offset >= to || token.text !== 'title') return false;
    const value = tokens[index + 1];
    return token.unrecovered || !value || value.offset >= to || value.unrecovered || !/^['"]/.test(value.text);
  });
}

function syntaxLocation(file: string, token: { line: number; column: number }): RelatedConstruct {
  return { file, line: token.line, column: token.column, construct: 'syntax-diagnostic' };
}

export function authoredRelationshipLocation(member: AuthoredRelationshipMember): RelatedConstruct {
  const start = member.node.$cstNode?.range?.start;
  return {
    file: member.file, line: (start?.line ?? 0) + 1, column: (start?.character ?? 0) + 1,
    construct: member.extension ? 'extend-block' : 'relationship',
  };
}

/** Anchor at a token that a contribution or title edit leaves in place. */
export function relationshipSite(file: string, node: { $cstNode?: CstRange }): ReferenceLocation | undefined {
  const offset = node.$cstNode?.offset;
  return offset === undefined ? undefined : { file, range: { offset, end: offset + 1 } };
}

function scopeHas(token: EvidenceToken, types: readonly string[]): boolean {
  for (let scope = token.scope; scope; scope = scope.$container) {
    if (types.includes(scope.$type ?? '')) return true;
  }
  return false;
}

const REFERENCE_WORD = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const CONNECTOR_ENDS = new Set(['->', '<->', ']->', ']<->']);
const NON_MODEL_SCOPES = ['ModelDeployments', 'ModelViews', 'ModelSpecification', 'Specification', 'Globals', 'ImportsFromPoject'];
const NON_SPECIFICATION_SCOPES = ['ModelDeployments', 'ModelViews', 'Globals', 'ImportsFromPoject'];

function unrecoveredRelationshipConnectors(
  tokens: readonly EvidenceToken[], extensions: boolean, want: RelationIdentity,
): EvidenceToken[] {
  const found: EvidenceToken[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const operator = tokens[index]!;
    const dot = operator.text === '.' && want.kind !== undefined &&
      tokens[index + 1]?.text === want.kind && REFERENCE_WORD.test(tokens[index + 2]?.text ?? '');
    if ((!dot && !CONNECTOR_ENDS.has(operator.text)) || !operator.unrecovered ||
        scopeHas(operator, ['Relation', 'ExtendRelation', ...NON_MODEL_SCOPES])) continue;
    if (operator.text.endsWith('<->') !== want.isBidirectional) continue;
    let left = index - 1;
    let kind = dot ? tokens[index + 1]!.text : undefined;
    if (operator.text.startsWith(']') || tokens[left]?.text === ']') {
      if (tokens[left]?.text === ']') left--;
      kind = tokens[left]?.text;
      left -= 2; // kind and opening bracket connector
    }
    if (kind !== undefined && kind !== want.kind) continue;
    const source = REFERENCE_WORD.test(tokens[left]?.text ?? '') ? tokens[left]!.text : '';
    if (source) {
      left--;
      while (tokens[left]?.text === '.' && REFERENCE_WORD.test(tokens[left - 1]?.text ?? '')) left -= 2;
    }
    if ((tokens[left]?.text === 'extend') !== extensions) continue;
    let right = index + (dot ? 2 : 1);
    while (tokens[right + 1]?.text === '.' && REFERENCE_WORD.test(tokens[right + 2]?.text ?? '')) right += 2;
    const target = REFERENCE_WORD.test(tokens[right]?.text ?? '') ? tokens[right]!.text : '';
    if ((endpointCouldName(source, want.sourceFqn) && endpointCouldName(target, want.targetFqn)) ||
      (want.isBidirectional && endpointCouldName(source, want.targetFqn) && endpointCouldName(target, want.sourceFqn))) found.push(operator);
  }
  return found;
}

/**
 * Merge the contributions of the `extend` blocks applying to a relationship
 * (in LikeC4 merge order) onto the relationship's own contribution.  Port of
 * the relation step of `buildModelData`: tags as a union; links of a block
 * appended unless one with the same url and label is already present (the
 * relationship's own duplicates stay); metadata per key, values of a key
 * present in more than one body without duplicates — a string when one value
 * remains, an array otherwise.
 *
 * @param own - The relationship's own contribution, with the defaults of its
 *              kind applied (see `applyKindDefaults`)
 */
export function mergeRelationContributions(own: Decorations, extensions: Decorations[]): Decorations {
  const tags = [...(own.tags ?? [])];
  const links: LinkValue[] = (own.links ?? []).map((l) => ({ ...l }));
  const metadata: MetadataMap = Object.create(null);
  for (const [key, value] of Object.entries(own.metadata ?? {})) metadata[key] = copy(value);

  for (const ext of extensions) {
    if (ext.tags) tags.push(...ext.tags);
    for (const link of ext.links ?? []) {
      const present = links.some((l) => l.url === link.url && (l.label ?? '') === (link.label ?? ''));
      if (!present) links.push({ ...link });
    }
    for (const [key, value] of Object.entries(ext.metadata ?? {})) {
      const existing = metadata[key];
      if (existing === undefined) {
        metadata[key] = copy(value);
        continue;
      }
      const merged = [...new Set([...toArray(existing), ...toArray(value)])];
      metadata[key] = merged.length === 1 ? merged[0]! : merged;
    }
  }

  const out: Decorations = {};
  const uniqueTags = [...new Set(tags)];
  if (uniqueTags.length > 0) out.tags = uniqueTags;
  if (links.length > 0) out.links = links;
  if (Object.keys(metadata).length > 0) out.metadata = metadata;
  return out;
}

function copy(value: MetadataScalar | MetadataScalar[]): MetadataScalar | MetadataScalar[] {
  return Array.isArray(value) ? [...value] : value;
}

function toArray(value: MetadataScalar | MetadataScalar[]): MetadataScalar[] {
  return Array.isArray(value) ? value : [value];
}
