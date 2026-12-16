/**
 * Text-edit operations that target the deployment model.
 *
 * Each function accepts pre-parsed documents plus contextual arguments and
 * returns the TextEdits that produce the desired structural change; the
 * mutator applies them atomically.
 */
import type { ParsedDocument } from '../parser/types.js';
import type {
  DeploymentAstNode,
  DeploymentDeclaration,
  DeploymentExtendRef,
  DeploymentFrame,
  DeploymentIndex,
  DeploymentRelationRef,
} from '../query/deployment-index.js';
import type { DeploymentResolver, DeploymentTarget } from '../query/deployment-resolver.js';
import type { BlockAddress, DeploymentEndpoint, DeploymentRelationshipInfo, ExtendAddress } from '../query/types.js';
import type { TextEdit } from './text-edit.js';
import type { TextInput } from './text-values.js';
import { blockInsertEdit, chooseBlockPlacement, type BlockPlacement } from './block-placement.js';
import { getNodeIndent } from './indent.js';
import { BodyInsertions } from './body-layout.js';
import {
  authoredExtendDocument, authoredExtendLocations, checkExtendAddress, selectAuthoredExtendBlock, withInsertions,
  type AuthoredExtendBlock, type AuthoredExtendSelection, type SelectedAuthoredExtend,
} from './extend-ops.js';
import type { BodyOwnerNode, CstNodeLike } from './cst-helpers.js';
import type { DeclarationForm, ElementStyle, RelationshipStyle } from './codegen.js';
import type { RelationshipStylePatch } from './style-ops.js';
import type { DeclarationPropertyPatch } from './element-ops.js';
import type { MetadataInput, MetadataPatch } from './metadata-values.js';
import { checkRelationshipIdentity, type RelationshipIdentityPatch } from './relationship-ops.js';
import { AuthoredExtendError, checkFile, checkReferenceForm, checkReferenceInput, InvalidWriteError } from './write-checks.js';

/** Options of `LikeC4Mutator.addDeploymentNode`. */
export interface AddDeploymentNodeOpts {
  /** Existing deployment block for top-level placement only. */
  block?: BlockAddress;
  /** Node name: one identifier; the node's id is the parent's id + `.` + name */
  name: string;
  /** Deployment node kind, declared by a specification (`deploymentNode vm`) */
  kind: string;
  /** Declaration spelling. Defaults to `name = kind`. */
  declarationForm?: DeclarationForm;
  /** Title, written inline when ordinary text, including `''`. */
  title?: TextInput;
  /** Summary, written in the body */
  summary?: TextInput;
  /** Description, written in the body */
  description?: TextInput;
  /** Technology, written in the body (a node has no inline technology) */
  technology?: TextInput;
  /** Tags, declared by a specification; a leading `#` is optional */
  tags?: string[];
  /** Links, each a URL with an optional label */
  links?: Array<{ url: string; label?: string }>;
  /** Metadata: key → value, or a list of values */
  metadata?: MetadataInput;
  /** Style, as for an element */
  style?: ElementStyle;
  /**
   * File of a root node (one of the loaded files; see
   * {@link chooseDeploymentPlacement}).  Not accepted for a child node,
   * which is written in its parent's declaration.
   */
  file?: string;
  /** Put the child in an authored extension of its parent. */
  extend?: ExtendAddress;
}

/** Options of `LikeC4Mutator.addDeploymentInstance`. */
export interface AddDeploymentInstanceOpts {
  /**
   * A written element reference (`app.api`) or a canonical imported identity
   * visible where `instanceOf` is written.
   */
  element: string;
  /**
   * Instance name: one identifier; the instance's id is the node's id + `.`
   * + name.  Without it the instance is written unnamed and its name is the
   * last segment of `element` as written
   */
  name?: string;
  /** Title, written inline when ordinary text, including `''`. */
  title?: TextInput;
  /** Summary, written in the body */
  summary?: TextInput;
  /** Description, written in the body */
  description?: TextInput;
  /** Technology, written in the body (an instance has no inline technology) */
  technology?: TextInput;
  /** Tags, declared by a specification; a leading `#` is optional */
  tags?: string[];
  /** Links, each a URL with an optional label */
  links?: Array<{ url: string; label?: string }>;
  /** Metadata: key → value, or a list of values */
  metadata?: MetadataInput;
  /** Style, as for an element */
  style?: ElementStyle;
  /**
   * Not accepted: an instance is written in the declaration of its node.  A
   * value is rejected on `file`.
   */
  file?: never;
  /** Put the instance in an authored extension of its node. */
  extend?: ExtendAddress;
}

/** Options of `LikeC4Mutator.addDeploymentRelationship`. */
export interface AddDeploymentRelationshipOpts {
  /** Existing deployment block for top-level placement only. */
  block?: BlockAddress;
  /** Relationship kind declared by a specification (`relationship calls`). */
  kind?: string;
  /** Use `dot` for a directed kinded relationship. The default is `bracket`. */
  kindForm?: 'bracket' | 'dot';
  /** Written as `<->` (or `-[kind]<->`) */
  bidirectional?: boolean;
  /** Title, written inline after the target (`''` is written as `''`) */
  title?: TextInput;
  /** Description, written in the body (LikeC4 ignores an inline one) */
  description?: TextInput;
  /** Technology, written in the body (LikeC4 ignores an inline one) */
  technology?: TextInput;
  /** Tags, declared by a specification; a leading `#` is optional */
  tags?: string[];
  /** Links, each a URL with an optional label */
  links?: Array<{ url: string; label?: string }>;
  /** Metadata: key → value, or a list of values */
  metadata?: MetadataInput;
  /** Style, as for a relationship */
  style?: RelationshipStyle;
  /**
   * File the relationship is written to (one of the loaded files; see
   * {@link chooseDeploymentPlacement})
   */
  file?: string;
  /** `nested` writes inside the source declaration. `top` selects a deployment block. */
  placement?: 'top' | 'nested';
  /** Put the relationship in an authored extension of this node. */
  extend?: DeploymentExtendSelector;
}

export function checkDeploymentRelationshipPlacement(options: {
  placement?: unknown; file?: unknown; extend?: unknown; kind?: unknown; kindForm?: unknown; bidirectional?: unknown;
}): void {
  const { placement, file, extend, kind, kindForm, bidirectional } = options;
  if (placement !== undefined && placement !== 'top' && placement !== 'nested') {
    throw new InvalidWriteError('placement', "expected 'top' or 'nested'");
  }
  if (placement === 'nested' && file !== undefined) {
    throw new InvalidWriteError('file', 'a nested relationship goes in the file of its source declaration');
  }
  if (extend !== undefined) {
    if (placement !== undefined) throw new InvalidWriteError('extend', 'extend requires an omitted placement');
    if (file !== undefined) throw new InvalidWriteError('file', 'file conflicts with the extension placement');
    const owner = typeof extend === 'object' && extend !== null && 'node' in extend ? extend.node : undefined;
    checkDeploymentExtendPlacement(extend, owner, undefined, 'extend.node');
  }
  if (kindForm !== undefined && kindForm !== 'bracket' && kindForm !== 'dot') {
    throw new InvalidWriteError('kindForm', "expected 'bracket' or 'dot'");
  }
  if (kindForm === 'dot' && (kind === undefined || bidirectional === true)) {
    throw new InvalidWriteError('kindForm', 'the dot form needs a directed relationship of a declared kind');
  }
}

/** Shared shape and owner checks for an opt-in deployment placement. */
export function checkDeploymentExtendPlacement(
  address: unknown, owner: unknown, file: unknown, ownerField: 'parent' | 'node' | 'extend.node',
): asserts address is ExtendAddress {
  checkExtendAddress(address);
  for (const key of Object.keys(address)) {
    if (key !== 'file' && key !== 'occurrence' && !(key === 'node' && ownerField === 'extend.node')) {
      throw new InvalidWriteError('extend.' + key, 'unknown extension selector field');
    }
  }
  if (typeof owner !== 'string' || owner === '') throw new InvalidWriteError(ownerField, 'an extension placement requires its owner node');
  checkReferenceForm(owner, ownerField);
  if (file !== undefined) throw new InvalidWriteError('file', 'file conflicts with the extension placement');
}

/**
 * Selects one deployment relationship by what
 * `LikeC4Mutator.listDeploymentRelationships` reports: its endpoints, and
 * optionally its kind and title.  A bidirectional relationship matches its
 * endpoints in either order.
 */
export interface DeploymentRelationshipSelector {
  /** Source endpoint: deployment id, plus the element FQN when it steps into an instance's element */
  source: DeploymentEndpoint;
  /** Target endpoint, as `source` */
  target: DeploymentEndpoint;
  /** Kind, as reported (`calls`); narrows the match */
  kind?: string;
  /** Title, as reported (own, else the kind's); narrows the match */
  title?: string;
  /** One-based occurrence among the original matches in the given file. */
  address?: DeploymentRelationshipAddress;
}

export interface DeploymentRelationshipAddress {
  file: string;
  occurrence: number;
}

export interface DeploymentRelationshipCandidate {
  source: DeploymentEndpoint;
  target: DeploymentEndpoint;
  bidirectional: boolean;
  kind?: string;
  title?: string;
  address: DeploymentRelationshipAddress;
  editable: boolean;
}

export class DeploymentRelationshipAmbiguityError extends InvalidWriteError {
  constructor(readonly candidates: readonly DeploymentRelationshipCandidate[], detail: string) {
    super('source', detail);
    this.name = 'DeploymentRelationshipAmbiguityError';
  }
}

/**
 * Patch of `LikeC4Mutator.updateDeploymentRelationship`.  Strings, tags and
 * links replace, metadata merges with `null` deleting a key, style merges
 * per field.
 */
export interface UpdateDeploymentRelationshipPatch {
  /** Change authored endpoint roles, kind, connector spelling or direction in the original container. */
  identity?: RelationshipIdentityPatch<DeploymentEndpoint>;
  /** Title, or null to remove its authored assignments. */
  title?: TextInput | null;
  /** Description, or null to remove its authored assignments. */
  description?: TextInput | null;
  /** Technology, or null to remove its authored assignments. */
  technology?: TextInput | null;
  /** Tags; an empty array clears them */
  tags?: string[];
  /** Links; an empty array clears them */
  links?: Array<{ url: string; label?: string }>;
  /** Metadata patch: key → value to set, or `null` to delete the key */
  metadata?: MetadataPatch;
  /** Style fields to set or clear with null. */
  style?: RelationshipStylePatch;
}

export function checkDeploymentRelationshipIdentity(identity: unknown): void {
  checkRelationshipIdentity(identity, (endpoint, field) => {
    if (Array.isArray(endpoint)) throw new InvalidWriteError(field, 'expected an endpoint { id, element? }');
    checkEndpointForm(endpoint as DeploymentEndpoint, field);
    for (const key of Object.keys(endpoint as object)) {
      if (key !== 'id' && key !== 'element') throw new InvalidWriteError(field + '.' + key, 'unknown endpoint field');
    }
  });
}

/** Options of `LikeC4Mutator.addDeploymentExtend`. */
export interface AddDeploymentExtendOpts {
  /** Provide a file or an existing deployment block. When both are given the files must agree. */
  file?: string;
  block?: BlockAddress;
  /** Tags contributed to the node, declared by a specification */
  tags?: string[];
  /** Links contributed to the node */
  links?: Array<{ url: string; label?: string }>;
  /** Metadata contributed to the node: key → value, or a list of values */
  metadata?: MetadataInput;
}

/**
 * Selects one `extend <node>` block: by the node id written after `extend`
 * and the file, plus the 1-based position among that node's blocks in the
 * file when the file has several.
 */
export interface DeploymentExtendSelector extends ExtendAddress {
  /** Deployment id of the extended node, as written after `extend` */
  node: string;
}

/** A `deployment { ... }` block of a document (`ModelDeployments`). */
interface DeploymentBlockNode {
  $cstNode?: CstNodeLike;
}

/**
 * Where a root deployment construct (a root node, a relationship at the
 * top level of a `deployment` block, an `extend <node>` block) is written:
 * the file, and the `deployment` block it is appended to (undefined when a
 * new block is appended at the end of the file).
 */
export type DeploymentPlacement = BlockPlacement<DeploymentBlockNode>;

/**
 * Patch of `LikeC4Mutator.updateDeploymentNode`: the fields of an element
 * patch, with the same semantics (strings, tags and links replace, style
 * merges per field, metadata merges with `null` deleting a key).
 */
export type UpdateDeploymentNodePatch = Omit<DeclarationPropertyPatch, 'bodyIcon'> & {
  /** A uniquely declared deployment node kind in the selected project. */
  kind?: string;
  declarationForm?: DeclarationForm;
};

/** Move a node to another node body, an authored extension, or a file's root deployment block. */
export interface MoveDeploymentNodeTarget {
  /** Existing deployment block for top-level placement only. */
  block?: BlockAddress;
  parent: string | null;
  file?: string;
  extend?: ExtendAddress;
}

/** Move an instance under a node, optionally into one of its authored extensions. */
export type MoveDeploymentInstanceTarget = Omit<MoveDeploymentNodeTarget, 'parent' | 'file' | 'block'> & { parent: string };

/** Validate destination fields in the same order for SDK and decoded requests. */
export function checkDeploymentMoveTarget(target: MoveDeploymentNodeTarget, allowRoot: boolean): void {
  const parent = target?.parent;
  if (parent !== null || !allowRoot) checkReferenceForm(parent as string, 'parent');
  if (parent !== null && target.file !== undefined) {
    throw new InvalidWriteError('file', 'only a root move accepts a destination file');
  }
  if (target.extend === undefined) return;
  if (parent === null) throw new InvalidWriteError('extend', 'a deployment extension requires a destination node');
  checkExtendAddress(target.extend, 'extend');
  const unknown = Object.keys(target.extend).find(key => key !== 'file' && key !== 'occurrence');
  if (unknown) throw new InvalidWriteError(`extend.${unknown}`, 'unknown extension selector field');
}

/**
 * Patch of `LikeC4Mutator.updateDeploymentInstance`: the fields of an
 * element patch.  Strings, tags and links replace the instance's own values,
 * style merges per field into its own style, and metadata is patched on the
 * instance's effective map (see the method).
 */
export type UpdateDeploymentInstancePatch = Omit<DeclarationPropertyPatch, 'bodyIcon'> & {
  /** New logical target, with the same reference forms as creation. */
  element?: string;
};

/** Replace the target of an instance while preserving its deployment id. */
export function instanceTargetEdits(declaration: DeploymentDeclaration, spelling: string, preserveName = false): TextEdit[] {
  const node = declaration.node as {
    name?: string;
    $cstNode?: CstNodeLike;
    target?: { $cstNode?: CstNodeLike; modelElement?: { value?: { $refNode?: CstNodeLike } } };
  };
  const target = node.target?.$cstNode;
  const start = node.$cstNode?.offset;
  if (!target || start === undefined) throw new InvalidWriteError('element', 'the instance has no recovered target token');
  const reference: TextEdit = { offset: target.offset, end: target.end, newText: spelling };
  if (node.name) return [reference];
  const originalName = preserveName ? node.target?.modelElement?.value?.$refNode : undefined;
  const carryName = originalName && { offset: originalName.offset, end: originalName.end };
  if (spelling.split('.').at(-1) !== declaration.name) {
    return [reference, {
      offset: start, end: start, newText: `${declaration.name} = `,
      ...(carryName && { copies: [{ ...carryName, at: 0 }] }),
    }];
  }
  if (carryName) reference.copies = [{ ...carryName, at: spelling.length - declaration.name.length }];
  return [reference];
}

/**
 * Choose where a root deployment construct is written (D4, D11): the
 * `deployment` case of {@link chooseBlockPlacement}.
 *
 * @param documents - Every loaded document by file name
 * @param file      - The caller's `file` option
 * @throws {InvalidWriteError} on `file` when `file` is not a loaded file, or
 *   when no file is loaded
 */
export function chooseDeploymentPlacement(
  documents: ReadonlyMap<string, ParsedDocument>,
  file: string | undefined,
): DeploymentPlacement {
  return chooseBlockPlacement<DeploymentBlockNode>('deployment', documents, file);
}

/**
 * The TextEdit that writes `snippet` at `placement` in `doc`: the
 * `deployment` case of {@link blockInsertEdit}.
 *
 * @param snippet - Produces the construct's text (one or more lines, without
 *                  the final line break) for the given indentation
 */
export function deploymentInsertEdit(
  doc: ParsedDocument,
  placement: DeploymentPlacement,
  snippet: (indent: string) => string,
): TextEdit {
  return blockInsertEdit('deployment', doc, placement, snippet);
}

/**
 * The AST node a construct written at `placement` resolves its references
 * from: the chosen `deployment` block, or — for a new block — the document
 * itself (an empty block adds no names to the document's scopes).
 */
export function placementContainer(doc: ParsedDocument, placement: DeploymentPlacement): DeploymentAstNode {
  return (placement.block ?? doc.ast) as DeploymentAstNode;
}

/**
 * Form check of a relationship endpoint `{ id, element? }`: `id` is a
 * reference (identifiers joined by `.`) and `element`, when given, an FQN.
 *
 * @param field - The endpoint option (`source`, `target`)
 * @throws {InvalidWriteError} on `<field>` when the endpoint is not an
 *   object, on `<field>.id` / `<field>.element` for a malformed part
 */
export function checkEndpointForm(endpoint: DeploymentEndpoint, field: string): void {
  if (typeof endpoint !== 'object' || endpoint === null) {
    throw new InvalidWriteError(field, `expected an endpoint { id, element? }, got ${JSON.stringify(endpoint)}`);
  }
  checkReferenceForm(endpoint.id, `${field}.id`);
  if (endpoint.element !== undefined) checkReferenceInput(endpoint.element, `${field}.element`);
}

/**
 * The text a relationship endpoint `{ id, element? }` is written as, and
 * the target it links to from `container` (see {@link placementContainer}).
 *
 * `id` is written as given and must resolve, by LikeC4's deployment
 * scoping, to a node or an instance.  `element` is the FQN of an element
 * below the element that instance deploys, as reads report it; it is
 * written as the path from the instance's element (`{ id: 'prod.vm1.db',
 * element: 'app.db.replLog' }` for an instance of `app.db` is written
 * `prod.vm1.db.replLog`), and that text must link to exactly this element.
 *
 * @param field - The endpoint option (`source`, `target`)
 * @param where - The insertion point, for messages
 * @throws {InvalidWriteError} on `<field>.id` when `id` does not resolve to
 *   a node or instance (an unknown or ambiguous name, a logical element),
 *   or steps into an element itself; on `<field>.element` when `id` is not
 *   an instance, or `element` is not an element below the instance's
 *   element that the written path links to
 */
export function endpointText(
  index: DeploymentIndex,
  resolver: DeploymentResolver,
  endpoint: DeploymentEndpoint,
  container: DeploymentAstNode,
  field: string,
  where: string,
  unique = false,
): { text: string; target: DeploymentTarget } {
  const { id, element } = endpoint;
  const resolved = resolver.resolveText(id, container);
  if (resolved === undefined || !('deployment' in resolved)) {
    throw new InvalidWriteError(
      `${field}.id`,
      `'${id}' does not resolve to one deployment node or instance from ${where} ` +
        `(a logical element is not a deployment endpoint; LikeC4 would report the relationship as not resolved)`,
    );
  }
  if (resolved.element !== undefined) {
    throw new InvalidWriteError(
      `${field}.id`,
      `'${id}' steps into element '${resolved.element}' of instance '${resolved.deployment}'; ` +
        `give the instance in id and the element FQN in element`,
    );
  }
  if (unique && index.declarations(resolved.deployment).length !== 1) {
    throw new InvalidWriteError(field + '.id', 'the deployment endpoint does not identify a unique declaration');
  }
  if (element === undefined) return { text: id, target: { deployment: resolved.deployment } };

  const declaration = index.declarations(resolved.deployment)[0];
  if (declaration?.type !== 'instance') {
    throw new InvalidWriteError(
      `${field}.element`,
      `'${id}' is the deployment node '${resolved.deployment}'; only an instance's element can be stepped into`,
    );
  }
  const base = resolver.instanceElement(declaration.node);
  if (base === undefined || !element.startsWith(base + '.')) {
    throw new InvalidWriteError(
      `${field}.element`,
      base === undefined
        ? `the element of instance '${resolved.deployment}' does not resolve, so '${element}' cannot be reached through it`
        : `'${element}' is not an element below '${base}', the element of instance '${resolved.deployment}'`,
    );
  }
  const text = `${id}.${element.slice(base.length + 1)}`;
  const linked = resolver.resolveText(text, container);
  if (!linked || !('deployment' in linked) || linked.deployment !== resolved.deployment || linked.element !== element) {
    throw new InvalidWriteError(
      `${field}.element`,
      `'${element}' is not an element of the loaded files reachable as '${text}' from ${where}`,
    );
  }
  return { text, target: { deployment: resolved.deployment, element } };
}

/**
 * Form check of a relationship selector: both endpoints as
 * {@link checkEndpointForm}, `kind` and `title` strings when given.
 *
 * @throws {InvalidWriteError} on `source` / `target` (and their `.id` /
 *   `.element`), `kind` or `title`
 */
export function checkSelectorForm(selector: DeploymentRelationshipSelector): void {
  if (typeof selector !== 'object' || selector === null) {
    throw new InvalidWriteError('source', `expected a selector { source, target, kind?, title? }, got ${JSON.stringify(selector)}`);
  }
  checkEndpointForm(selector.source, 'source');
  checkEndpointForm(selector.target, 'target');
  for (const field of ['kind', 'title'] as const) {
    if (selector[field] !== undefined && typeof selector[field] !== 'string') {
      throw new InvalidWriteError(field, `expected a string, got ${JSON.stringify(selector[field])}`);
    }
  }
  const address = selector.address;
  if (address === undefined) return;
  if (address === null || typeof address !== 'object' || Array.isArray(address)) {
    throw new InvalidWriteError('address', 'expected a file and one-based occurrence');
  }
  for (const key of Object.keys(address)) {
    if (key !== 'file' && key !== 'occurrence') throw new InvalidWriteError('address.' + key, 'unknown address field');
  }
  if (typeof address.file !== 'string' || address.file === '') throw new InvalidWriteError('address.file', 'expected a non-empty file');
  if (!Number.isSafeInteger(address.occurrence) || address.occurrence < 1) {
    throw new InvalidWriteError('address.occurrence', 'expected a positive safe integer');
  }
}

/**
 * The one deployment relationship `selector` matches (see
 * {@link DeploymentRelationshipSelector}) among the relationships of the
 * index, compared with `reported` — what the reads report for them.
 *
 * @param relations - Every deployment relationship of the index
 * @param reported  - The relationships as listed by the reads
 * @param writes    - Whether the caller writes: an addressed file must then
 *   also be editable (a read takes a read-only file, lc4m-15.79 D6)
 * @throws {InvalidWriteError} on `source` when no relationship matches, or
 *   several do (naming them)
 */
export function selectDeploymentRelationship(
  relations: readonly DeploymentRelationRef[],
  reported: readonly DeploymentRelationshipInfo[],
  selector: DeploymentRelationshipSelector,
  fileKey: (file: string) => string,
  files: Iterable<string>,
  editable: (file: string) => boolean,
  writes = true,
): { relation: DeploymentRelationRef; info: DeploymentRelationshipInfo } {
  const matches = reported.filter((info) => {
    if (selector.kind !== undefined && info.kind !== selector.kind) return false;
    if (selector.title !== undefined && info.title !== selector.title) return false;
    const forward = sameEndpoint(info.source, selector.source) && sameEndpoint(info.target, selector.target);
    const backward =
      info.bidirectional && sameEndpoint(info.source, selector.target) && sameEndpoint(info.target, selector.source);
    return forward || backward;
  });
  if (selector.address) {
    let key: string;
    try {
      key = fileKey(selector.address.file);
    } catch {
      throw new InvalidWriteError('address.file', 'expected a file below the workspace root');
    }
    const documents = [...files].filter(file => fileKey(file) === key);
    if (documents.length !== 1 || (writes && !editable(documents[0]!))) {
      throw new InvalidWriteError('address.file', `file ${JSON.stringify(selector.address.file)} must identify one loaded editable document`);
    }
    const addressed = matches.filter(info => info.file === documents[0])[selector.address.occurrence - 1];
    if (!addressed) throw new InvalidWriteError('address.occurrence', 'no deployment relationship matches this occurrence in the addressed file');
    return selectedDeploymentRelation(relations, addressed);
  }
  const [match] = matches;
  if (!match) {
    throw new InvalidWriteError(
      'source',
      `no deployment relationship ${describeSelector(selector)} is declared in the loaded files`,
    );
  }
  if (matches.length > 1) {
    const counts = new Map<string, number>();
    const candidates = matches.map(({ file, source, target, bidirectional, kind, title }): DeploymentRelationshipCandidate => {
      if (file === undefined) throw new Error('internal: a deployment relationship without a file name');
      const key = fileKey(file);
      const occurrence = (counts.get(key) ?? 0) + 1;
      counts.set(key, occurrence);
      return { source, target, bidirectional, ...(kind !== undefined && { kind }), ...(title !== undefined && { title }),
        address: { file: key, occurrence }, editable: editable(file) };
    });
    throw new DeploymentRelationshipAmbiguityError(candidates,
      `${matches.length} deployment relationships match ${describeSelector(selector)} (` +
        matches.map((info, i) => describeRelationship(info) + ` address ${JSON.stringify(candidates[i]!.address)}` +
          (candidates[i]!.editable ? '' : ' (read-only)')).join('; ') +
        `); narrow the selector by kind or title` +
        (matches.every((m) => m.kind === match.kind && m.title === match.title)
          ? ', or use an address: they have the same endpoints, kind and title'
          : ''),
    );
  }
  return selectedDeploymentRelation(relations, match);
}

function selectedDeploymentRelation(relations: readonly DeploymentRelationRef[], match: DeploymentRelationshipInfo) {
  const relation = relations.find(
    (r) => r.file === match.file && (r.node.$cstNode as { offset?: number } | undefined)?.offset === match.sourceRange.offset,
  );
  if (!relation) throw new Error('internal: a reported deployment relationship without its declaration');
  return { relation, info: match };
}

function sameEndpoint(reported: DeploymentEndpoint, selected: DeploymentEndpoint): boolean {
  return reported.id === selected.id && reported.element === selected.element;
}

function describeEndpoint(endpoint: DeploymentEndpoint): string {
  return endpoint.element === undefined ? `'${endpoint.id}'` : `'${endpoint.id}' (element '${endpoint.element}')`;
}

function describeSelector(selector: DeploymentRelationshipSelector): string {
  const narrowing = [
    selector.kind !== undefined ? `kind '${selector.kind}'` : undefined,
    selector.title !== undefined ? `title '${selector.title}'` : undefined,
  ].filter((part) => part !== undefined);
  return (
    `from ${describeEndpoint(selector.source)} to ${describeEndpoint(selector.target)}` +
    (narrowing.length > 0 ? ` with ${narrowing.join(' and ')}` : '')
  );
}

/** `'a' -> 'b' [kind k] ['title'] in '<file>' at line <n>`, for the candidates of an ambiguous selector. */
function describeRelationship(info: DeploymentRelationshipInfo): string {
  const arrow = info.bidirectional ? '<->' : '->';
  return (
    `${describeEndpoint(info.source)} ${arrow} ${describeEndpoint(info.target)}` +
    (info.kind !== undefined ? ` kind '${info.kind}'` : '') +
    (info.title !== undefined ? ` title '${info.title}'` : '') +
    ` in '${info.file ?? ''}' at line ${info.sourceRange.line + 1}`
  );
}

/** The `extend <node>` blocks of `node` written in `file`, in source order. */
export function extendBlocksIn(index: DeploymentIndex, node: string, file: string): DeploymentExtendRef[] {
  const offset = (block: DeploymentExtendRef): number => (block.node.$cstNode as { offset?: number } | undefined)?.offset ?? 0;
  return index
    .extendBlocks(node)
    .filter((block) => block.file === file)
    .sort((a, b) => offset(a) - offset(b));
}

/**
 * The one `extend <node>` block `selector` selects, with its 1-based
 * occurrence.
 *
 * @throws {InvalidWriteError} on `node` when it is not a reference or the
 *   file has no block of it; on `file` when the file is not loaded; on
 *   `occurrence` when it is not a positive whole number or exceeds the
 *   blocks, or when the file has several blocks of the node and no
 *   occurrence is given (naming them)
 */
export function selectExtendBlock(
  index: DeploymentIndex,
  loadedFiles: Iterable<string>,
  selector: DeploymentExtendSelector,
): { block: DeploymentExtendRef; occurrence: number } {
  const { node, file, occurrence } = selector;
  checkReferenceForm(node, 'node');
  checkFile(file, loadedFiles);
  if (occurrence !== undefined && (!Number.isInteger(occurrence) || occurrence < 1)) {
    throw new InvalidWriteError('occurrence', `expected a whole number from 1, got ${JSON.stringify(occurrence)}`);
  }
  const blocks = extendBlocksIn(index, node, file);
  if (blocks.length === 0) throw new InvalidWriteError('node', `'${file}' has no 'extend ${node}' block`);
  const line = (block: DeploymentExtendRef): number =>
    ((block.node.$cstNode as { range?: { start: { line: number } } } | undefined)?.range?.start.line ?? 0) + 1;
  if (occurrence === undefined && blocks.length > 1) {
    throw new InvalidWriteError(
      'occurrence',
      `'${file}' has ${blocks.length} 'extend ${node}' blocks (at lines ${blocks.map(line).join(', ')}); ` +
        `give the occurrence, 1 to ${blocks.length}`,
    );
  }
  const chosen = occurrence ?? 1;
  const block = blocks[chosen - 1];
  if (!block) {
    throw new InvalidWriteError(
      'occurrence',
      `'${file}' has ${blocks.length} 'extend ${node}' block${blocks.length === 1 ? '' : 's'}; there is no occurrence ${chosen}`,
    );
  }
  return { block, occurrence: chosen };
}

/** Select an editable extension of one uniquely declared deployment node. */
export function selectAuthoredDeploymentExtend(
  index: DeploymentIndex,
  resolver: DeploymentResolver,
  documents: ReadonlyMap<string, ParsedDocument>,
  editable: ReadonlySet<string> | undefined,
  node: string,
  address: ExtendAddress,
  ownerField: string,
  prefix: string,
): SelectedAuthoredExtend<DeploymentExtendRef> {
  return withInsertions(authoredDeploymentExtendBlock(index, resolver, documents, editable, node, address, ownerField, prefix));
}

/**
 * {@link selectAuthoredDeploymentExtend} without the insertion points; with
 * `usable: false` (a read) also in a file with syntax errors (lc4m-15.79 D6).
 */
export function authoredDeploymentExtendBlock(
  index: DeploymentIndex,
  resolver: DeploymentResolver,
  documents: ReadonlyMap<string, ParsedDocument>,
  editable: ReadonlySet<string> | undefined,
  node: string,
  address: ExtendAddress,
  ownerField: string,
  prefix: string,
  selection: AuthoredExtendSelection = {},
): AuthoredExtendBlock<DeploymentExtendRef> {
  checkReferenceForm(node, ownerField);
  checkExtendAddress(address, prefix);
  const doc = authoredExtendDocument(address, documents, editable, prefix, selection);
  const blocks = index.extendBlocks(node);
  const owners = index.declarations(node);
  if (owners.length !== 1 || owners[0]?.type !== 'node' || resolver.resolveStrictText(node) !== node) {
    throw new AuthoredExtendError(ownerField, 'indeterminate-extend-set', 'expected one declared deployment node for ' + JSON.stringify(node),
      authoredExtendLocations(blocks.filter(block => block.file === address.file)));
  }
  return selectAuthoredExtendBlock(blocks, address, doc, ownerField, prefix);
}

/** Ids of the nodes and instances declared directly in the body of the `extend` block `block`. */
export function idsDeclaredIn(index: DeploymentIndex, block: DeploymentExtendRef): string[] {
  const ids: string[] = [];
  for (const id of index.ids()) {
    if (index.declarations(id).some((declaration) => declaration.frames.at(-1)?.node === block.node)) ids.push(id);
  }
  return ids;
}

/**
 * The one declaration of deployment node `id`: the id must be declared
 * exactly once, and as a node.  Used for the node a write addresses and for
 * the parent a child is added to.
 *
 * @param field - The option that holds `id` (`id`, `parent`)
 * @throws {InvalidWriteError} on `field` when nothing is declared with the
 *   id, when it is an instance, or when it is declared more than once
 *   (naming the declarations)
 */
export function nodeDeclaration(index: DeploymentIndex, id: string, field: string): DeploymentDeclaration {
  const declaration = singleDeclaration(index, id, field, 'deployment node');
  if (declaration.type !== 'node') {
    throw new InvalidWriteError(field, `'${id}' is an instance, not a deployment node`);
  }
  return declaration;
}

/**
 * The one declaration of deployed instance `id`: the id must be declared
 * exactly once, and as an instance.
 *
 * @param field - The option that holds `id`
 * @throws {InvalidWriteError} on `field` when nothing is declared with the
 *   id, when it is a node, or when it is declared more than once (naming the
 *   declarations)
 */
export function instanceDeclaration(index: DeploymentIndex, id: string, field: string): DeploymentDeclaration {
  const declaration = singleDeclaration(index, id, field, 'deployed instance');
  if (declaration.type !== 'instance') {
    throw new InvalidWriteError(field, `'${id}' is a deployment node, not an instance`);
  }
  return declaration;
}

/** The only declaration of `id`, of any type (see {@link nodeDeclaration}). */
export function singleDeclaration(index: DeploymentIndex, id: string, field: string, what = 'deployment node or instance'): DeploymentDeclaration {
  const declarations = index.declarations(id);
  const [declaration] = declarations;
  if (!declaration) {
    throw new InvalidWriteError(field, `${JSON.stringify(id)} is not the id of a ${what} of the loaded files`);
  }
  if (declarations.length > 1) {
    const candidates = declarations.map(describeDeclaration).join(', ');
    throw new InvalidWriteError(field, `'${id}' is declared ${declarations.length} times (${candidates}); it is ambiguous`);
  }
  return declaration;
}

/** `a <type> in '<file>' at line <n>`, for the candidates of an ambiguous id. */
function describeDeclaration(declaration: DeploymentDeclaration): string {
  const line = (declaration.node.$cstNode as { range?: { start: { line: number } } } | undefined)?.range?.start.line;
  const what = declaration.type === 'node' ? 'a node' : 'an instance';
  return `${what} in '${declaration.file ?? ''}'${line === undefined ? '' : ` at line ${line + 1}`}`;
}

/**
 * The TextEdit that writes `snippet` at the end of the body of the
 * declaration `owner` in `doc`, or — when the declaration has no body —
 * gives it a body `{ ... }` holding the snippet.
 *
 * @param snippet - Produces the construct's text (one or more lines, without
 *                  the final line break) for the given indentation
 */
export function declarationBodyInsertEdit(
  doc: ParsedDocument,
  owner: DeploymentAstNode,
  snippet: (indent: string) => string,
): TextEdit {
  const { fullText } = doc;
  const inserts = BodyInsertions.forDeclaration(owner as BodyOwnerNode, fullText, getNodeIndent(owner, fullText));
  inserts.append(snippet(inserts.innerIndent) + '\n');
  const [edit] = inserts.apply([]);
  if (!edit) throw new Error('internal: no edit for the body insertion');
  return edit;
}

/** True when deployment id `id` is `root` or lies below it. */
export function isInSubtree(id: string, root: string): boolean {
  return id === root || id.startsWith(root + '.');
}

/**
 * True when frames `frames` (of a relationship or declaration) lie inside
 * the subtree of `root`: in the body of a node or instance of the subtree,
 * or in an `extend` block of one.
 */
export function isNestedInSubtree(frames: readonly DeploymentFrame[], root: string): boolean {
  return frames.some((frame) => isInSubtree(frame.type === 'extend' ? frame.target : frame.id, root));
}

/**
 * True when the source or the target written on `relation` resolves into
 * the subtree of `root` (a node or instance of it, or an element stepped
 * into through an instance of it).  Each endpoint is resolved on its own,
 * so a relationship whose other endpoint does not resolve still counts.
 */
export function relationEndpointInSubtree(
  resolver: DeploymentResolver,
  relation: DeploymentRelationRef,
  root: string,
): boolean {
  return (['source', 'target'] as const).some((role) => {
    const ref = relation.node[role] as Parameters<DeploymentResolver['resolveReference']>[0] | undefined;
    const target = ref && resolver.resolveReference(ref);
    return target !== undefined && 'deployment' in target && isInSubtree(target.deployment, root);
  });
}

/**
 * The references in the rules of deployment views that resolve into the
 * subtree of `root`, each as `'<reference>' in view '<name>' ('<file>')`, in
 * document order.
 */
export function viewReferencesIntoSubtree(index: DeploymentIndex, resolver: DeploymentResolver, root: string): string[] {
  const out: string[] = [];
  index.documents.forEach(({ file }, document) => {
    for (const reference of resolver.viewReferences(document)) {
      const target = reference.target;
      if (target === undefined || !('deployment' in target) || !isInSubtree(target.deployment, root)) continue;
      out.push(`'${reference.text}' in view '${viewName(reference.node) ?? ''}' ('${file ?? ''}')`);
    }
  });
  return out;
}

/** Name of the view enclosing AST node `node`. */
function viewName(node: DeploymentAstNode): string | undefined {
  let current = node as { $type?: string; $container?: unknown; name?: string } | undefined;
  while (current && current.$type !== 'DeploymentView') current = current.$container as typeof current;
  return current?.name;
}

