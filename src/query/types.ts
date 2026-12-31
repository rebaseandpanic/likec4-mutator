import type { DeclaredMetadataMap, MetadataMap } from '../mutator/metadata-ops.js';
import type { ElementStyle, RelationshipStyle } from '../mutator/codegen.js';
import type { DeploymentExtendSelector, DeploymentRelationshipSelector } from '../mutator/deployment-ops.js';
import type { ElementExtendSelector } from '../mutator/extend-ops.js';
import type { RelationshipExtendSelector, RelationshipSelector } from '../mutator/relationship-selector.js';
import type { TextInput } from '../mutator/text-values.js';
import type { LinkedTarget } from './deployment-resolver.js';
import type { SourceAddress } from '../workspace/source-address.js';

/** Position of a construct in the source text of its file. */
export interface SourceRange {
  /** Offset of the first character (0-based) */
  offset: number;
  /** Offset just past the last character */
  end: number;
  /** Line of the first character (0-based) */
  line: number;
  /** Column of the first character (0-based) */
  column: number;
}

/** Provider declaration and every import occurrence contributing this element. */
export interface ImportedElementOrigin {
  project: string;
  file: string;
  localFqn: string;
  range: SourceRange;
  imports: ReadonlyArray<{ file: string; range: SourceRange; address: SourceAddress }>;
}

/**
 * Tags, links and metadata as written in one body (an element declaration or
 * an `extend` block).  Absent fields mean the body declares none.
 */
export interface ElementDecorations {
  /** Tags in source order */
  tags?: string[];
  /** Links in source order */
  links?: Array<{ url: string; label?: string }>;
  /**
   * Metadata as declared in the body's first `metadata { ... }` block (the
   * only one LikeC4 reads): `key true` reads as a Boolean, `key 'value'` as a string,
   * `key ['v1', ...]` as an array (also with a single element); when a key
   * is repeated inside the block, the last value is reported.
   */
  metadata?: DeclaredMetadataMap;
}

/** Select an authored extension of one owner or relationship identity. */
export interface ExtendAddress {
  /** The loaded source key of the extension. */
  file: string;
  /** One-based occurrence in that file. Omit only when the candidate is unique. */
  occurrence?: number;
}

/** A named extension's address in the current source snapshot. */
export interface AuthoredExtendAddress extends ExtendAddress {
  occurrence: number;
}

/** One authored extension of an element, relationship or deployment node. */
export interface ExtendContribution extends ElementDecorations {
  /**
   * Name of the file that holds the block — the key passed to
   * `LikeC4Mutator.fromFiles`, or the `file` given to `WorkspaceIndex`.
   * Absent when the document was indexed without a name.
   */
  file?: string;
  /** Address among the same identity's extensions in this file. Absent for anonymous sources. */
  address?: AuthoredExtendAddress;
  /** Position of the whole `extend` block in its file */
  sourceRange: SourceRange;
  /**
   * For the block of a relationship (`extend a -> b`, `extend a <-> b`):
   * whether it is bidirectional, part of the identity it is matched by
   * (D69).  Absent on the block of an element or deployment node.
   */
  bidirectional?: boolean;
}

/**
 * The declaration of an element or relationship kind in a `specification`
 * block (`element <kind> { ... }` / `relationship <kind> { ... }`) and the
 * defaults it writes.  When a kind is declared more than once, this is the
 * declaration LikeC4 uses: the one of the last document (files sorted as for
 * {@link ElementInfo.extendedBy}); within a document the last one for an
 * element kind, the first one for a relationship kind.  (LikeC4's validator
 * reports a duplicate kind as an error; the library does not.)
 */
export interface KindDefaults {
  /** Kind name, as in {@link ElementInfo.kind} / {@link RelationshipInfo.kind} */
  kind: string;
  /**
   * File of the declaration — the key passed to `LikeC4Mutator.fromFiles`,
   * or the `file` given to `WorkspaceIndex`.  Absent when the document was
   * indexed without a name.
   */
  file?: string;
  /** Position of the declaration in its file */
  sourceRange: SourceRange;
  /** Default title, normalized as {@link ElementInfo.title} */
  title?: string;
  /** Default summary (element kinds only), normalized as {@link ElementInfo.summary} */
  summary?: string;
  /** Default description, normalized as {@link ElementInfo.description} */
  description?: string;
  /** Default technology, normalized as {@link ElementInfo.technology} */
  technology?: string;
  /** Default notation, normalized as a plain value */
  notation?: string;
  /** Default tags as written, in source order */
  tags?: string[];
  /** Default links as written, in source order */
  links?: Array<{ url: string; label?: string }>;
}

/**
 * Information about a model element resolved with its FQN.
 *
 * `title`, `summary`, `description`, `technology`, `tags`, `links` and
 * `metadata` are the element's effective values, the way LikeC4 builds its
 * model: the defaults of the element's kind (see
 * {@link ElementInfo.fromSpecification}), overridden or extended by the
 * declaration, then merged with every `extend` block of the element.
 * `fromSpecification`, `declared` and `extendedBy` tell where they come from.
 *
 * `ownStyle` and `style` are its own and effective styles (D74); see
 * {@link ElementInfo.style}.
 *
 * Kind notation is available through {@link ElementInfo.fromSpecification}.
 */
export interface ElementInfo {
  /** Fully qualified name, e.g. 'app.api' or '@provider.app.api' */
  fqn: string;
  /** Origin of a provider contribution, including its imports in the selected project. */
  importedFrom?: ImportedElementOrigin;
  /** Local identifier, e.g. 'api' */
  name: string;
  /** Element kind reference text, e.g. 'service' */
  kind: string;
  /**
   * Title as LikeC4 computes it: the element's own — the one written after
   * the kind (`name = kind 'title'`), otherwise the body `title` property
   * (the last one) — when non-empty; otherwise the title of its kind when
   * that is non-empty; otherwise the element name.  Always defined.
   * Normalized as LikeC4 does (see {@link ElementInfo.technology})
   */
  title: string;
  /**
   * Summary as LikeC4 computes it: the one written after the title
   * (`name = kind 'title' 'summary'`) when non-empty, otherwise the body
   * `summary` property (the last one, an empty one included), otherwise the
   * summary of its kind.  Normalized as LikeC4 does (see
   * {@link ElementInfo.technology})
   */
  summary?: string;
  /**
   * Description: the body `description` property (the last one, an empty
   * one included), otherwise the description of its kind.  Normalized as
   * LikeC4 does (see {@link ElementInfo.technology})
   */
  description?: string;
  /**
   * Technology as LikeC4 reads it: the one written after the summary
   * (`name = kind 'title' 'summary' 'technology'`, an empty one included),
   * otherwise the body `technology` property (the last one), otherwise the
   * technology of its kind. In a bound project with `inferTechnologyFromIcon`
   * enabled, a missing or empty technology is read from the effective library
   * icon when it supports inference. Imported elements use the source project's
   * inference setting and aliases. Flat reads report the authored or kind value.
   *
   * `title`, `summary`, `description` and `technology` are plain strings
   * normalized as LikeC4 normalizes them: common indentation removed and
   * trimmed (a technology written after the summary is also joined into one
   * line), a Markdown string (`'''...'''`) read as its content, so a
   * whitespace-only Markdown summary or description reads as `''`.  An empty
   * Markdown `title` or `technology` is no value.
   */
  technology?: string;
  /**
   * Effective tags: those of the element's kind, then those of the
   * declaration, then those of each `extend` block in merge order (see
   * {@link ElementInfo.extendedBy}), without duplicates.
   */
  tags?: string[];
  /**
   * Effective links: those of the declaration — or, when it has none, those
   * of the element's kind — followed by those of each `extend` block in
   * merge order.  Duplicates are kept, as in LikeC4.  A label is read as
   * LikeC4 does: dedented, trimmed and joined into one line; an empty label
   * is absent.
   */
  links?: Array<{ url: string; label?: string }>;
  /**
   * Effective metadata: every string value is dedented and
   * trimmed and empty values are dropped; every remaining value of a key —
   * from the declaration, then from each `extend` block in merge order — is
   * collected; when a key occurs in more than one body, duplicate values are
   * dropped without equating Boolean values with their quoted spellings.
   * A key with a single value maps to that scalar, otherwise to an array.
   */
  metadata?: MetadataMap;
  /**
   * Own style: the first `style { ... }` block of the declaration — later
   * properties overriding earlier ones — then a body-level `icon`
   * overriding `style.icon`.  Values as written (opacity `'40%'`), no theme
   * defaults; absent when no field is set (D18, D74)
   */
  ownStyle?: ElementStyle;
  /** `icon` written directly in the model element body. */
  bodyIcon?: string;
  /** `icon` written in the first `style` block of the model element. */
  styleBlockIcon?: string;
  /**
   * Effective style. A bound project starts with its presentation defaults,
   * then applies the declaration's kind style and {@link ElementInfo.ownStyle}.
   * Imported elements use the selected project's presentation and the
   * provider's authored styles. Flat reads start with the kind style.
   */
  style?: ElementStyle;
  /**
   * The specification declaration of the element's kind and the defaults it
   * writes, its style included; absent when no specification declares the
   * kind (LikeC4 then leaves the element out of its model).
   */
  fromSpecification?: ElementKindDefaults;
  /** Tags, links and metadata written in the element's own declaration body */
  declared: ElementDecorations;
  /**
   * Every `extend X { ... }` block whose target is exactly this element, in
   * the order LikeC4 merges them: files sorted by path (natural, segment by
   * segment — `ext9.c4` before `ext10.c4`), then source order within a
   * file.  Blocks that only declare nested elements, or nothing, are listed
   * too.
   */
  extendedBy: ExtendContribution[];
  /** FQNs of direct children, including those declared in `extend` blocks of any file */
  children: string[];
  /** FQN of the parent element, undefined for root elements */
  parentFqn?: string;
  /** Position of the declaration in its file */
  sourceRange: SourceRange;
}

/**
 * Information about a relationship between two elements.
 *
 * `title`, `description`, `technology`, `tags`, `links` and `metadata` are
 * the relationship's effective values, the way LikeC4 builds its model: the
 * defaults of its kind (see {@link RelationshipInfo.fromSpecification}),
 * overridden or extended by its own values, then merged with every
 * `extend a -> b { ... }` block that applies to it.  `fromSpecification`,
 * `declared` and `extendedBy` tell where they come from.  Style and notation
 * are not covered.
 */
export interface RelationshipInfo {
  /** Authored navigation text and its unique dynamic view target when resolved. */
  navigateTo?: { text: string; target: string | null };
  /** FQN of the source element */
  sourceFqn: string;
  /** FQN of the target element */
  targetFqn: string;
  /**
   * Title: its own — the one after the target, otherwise the body `title`
   * property (the last one) — when non-empty, otherwise the title of its
   * kind when that declares one, otherwise its own (`''` or none), as LikeC4
   * computes it.  Normalized as for {@link ElementInfo.title}
   */
  title?: string;
  /** Relationship kind as written: `app -[calls]-> api` or `app .calls api` */
  kind?: string;
  /**
   * Whether the relationship is bidirectional (`<->`, `-[k]<->`), as
   * LikeC4's `isBidirectional` — the field deployment relationships report
   * (D69)
   */
  bidirectional: boolean;
  /**
   * Technology: the one after the description
   * (`a -> b 'title' 'description' 'technology'`, an empty one included,
   * joined into one line), otherwise the body `technology` property (an
   * empty one included), otherwise the technology of its kind, as LikeC4
   * computes it.  Normalized as for {@link ElementInfo.technology}
   */
  technology?: string;
  /**
   * Description: the one after the title when non-empty, otherwise the body
   * `description` property (an empty one included), otherwise the
   * description of its kind, as LikeC4 computes it.  Normalized as for
   * {@link ElementInfo.description}
   */
  description?: string;
  /**
   * Effective tags: those of its kind, then the relationship's own — those
   * written on the relation line, or else those of its body — then those of
   * each `extend` block in merge order (see
   * {@link RelationshipInfo.extendedBy}), without duplicates.
   */
  tags?: string[];
  /**
   * Effective links: the relationship's own — or, when it has none, those
   * of its kind — then those of each `extend` block in merge order — a
   * block's link is skipped when a link with the same url and label is
   * already present (duplicates before that are kept), as in LikeC4.  Labels are read as for
   * {@link ElementInfo.links}.
   */
  links?: Array<{ url: string; label?: string }>;
  /**
   * Effective metadata, normalized and merged as for
   * {@link ElementInfo.metadata}: the relationship's first `metadata { ... }`
   * block, then the first block of each `extend` block in merge order.
   */
  metadata?: MetadataMap;
  /**
   * Own style: the first `style { ... }` block of the relationship (`line`,
   * `color`, `head`, `tail`), values as written; absent when no field is set
   */
  ownStyle?: RelationshipStyle;
  /**
   * Effective style, with own fields overriding the relationship kind.
   * A bidirectional `tail` falls back to the authored head from those two
   * layers, then `'normal'`. A bound project fills missing color, line and
   * head from its presentation defaults after the tail has been determined.
   */
  style?: RelationshipStyle;
  /**
   * The specification declaration of the relationship's kind and the
   * defaults it writes, its style and `multiple` included; absent when the
   * relationship has no kind or no specification declares it.
   */
  fromSpecification?: RelationshipKindDefaults;
  /** Tags, links and metadata written in the relationship itself */
  declared: ElementDecorations;
  /**
   * Every `extend a -> b { ... }` block that applies to this relationship,
   * in the order LikeC4 merges them (files sorted as for
   * {@link ElementInfo.extendedBy}, then source order).  A block applies
   * when its endpoints (resolved to FQNs), kind, title and direction equal
   * the relationship's: no kind matches no kind only (a kind no
   * specification declares counts as no kind); titles are compared
   * dedented and trimmed, a relationship without a title being compared with
   * the title of its kind's specification when that declares one; the
   * endpoints of a bidirectional relationship match in either order.  One
   * block applies to every relationship it matches.
   */
  extendedBy: ExtendContribution[];
  /** Position in source */
  sourceRange: {
    offset: number;
    end: number;
    line: number;
    column: number;
  };
}

/**
 * Summary of the specification block.
 */
export interface SpecificationInfo {
  /** Declared element kinds, e.g. ['system', 'service', 'database'] */
  elementKinds: string[];
  /** Declared tags, e.g. ['deprecated', 'backend'] */
  tags: string[];
  /** Declared relationship kinds, e.g. ['uses', 'requests'] */
  relationshipKinds: string[];
  /**
   * Declared deployment node kinds (`deploymentNode <kind>`), e.g.
   * ['environment', 'zone'].  Present only when at least one is declared;
   * their defaults are read with `LikeC4Mutator.getDeploymentNodeKind`.
   */
  deploymentNodeKinds?: string[];
  /** Selected definitions in first-seen name order. */
  elementKindDetails: ElementKindDefaults[];
  relationshipKindDetails: RelationshipKindDefaults[];
  deploymentNodeKindDetails: DeploymentNodeKindDefaults[];
  tagDetails: SpecificationTagDetail[];
  colors: SpecificationColorDetail[];
}

/** A written tag declaration. Color is the declared reference or literal. */
export interface SpecificationTagDetail {
  name: string;
  color?: string;
  file?: string;
  sourceRange: SourceRange;
}

/** A written custom color declaration, with the original literal spelling. */
export interface SpecificationColorDetail {
  name: string;
  value: string;
  file?: string;
  sourceRange: SourceRange;
}

/**
 * The declaration of an element kind and the defaults it writes (see
 * {@link KindDefaults}), with its style (D89).
 */
export interface ElementKindDefaults extends KindDefaults {
  /**
   * Default style as written in the kind's `style { ... }` block: the first
   * block, the last value of a repeated field, values as written (opacity
   * as `'40%'`), no theme defaults
   */
  style?: ElementStyle;
}

/**
 * The declaration of a relationship kind and the defaults it writes (see
 * {@link KindDefaults}), with its style and `multiple` (D89).
 */
export interface RelationshipKindDefaults extends KindDefaults {
  /** Default style: the `line`, `color`, `head` and `tail` written in the kind, values as written */
  style?: RelationshipStyle;
  /** The kind's `multiple` flag, as written; absent when not written */
  multiple?: boolean;
}

/**
 * The declaration of a deployment node kind in a `specification` block
 * (`deploymentNode <kind> { ... }`) and the defaults it writes, chosen as for
 * an element kind when the kind is declared more than once (see
 * {@link KindDefaults}).
 */
export interface DeploymentNodeKindDefaults extends KindDefaults {
  /**
   * Default style as written in the kind's `style { ... }` block: the first
   * block, the last value of a repeated field, values as written (opacity
   * as `'40%'`), no theme defaults
   */
  style?: ElementStyle;
}

/**
 * One end of a deployment relationship.  `id` is a deployment id — of a node
 * or of an instance; when the endpoint steps into the element of an instance
 * (`prod.db.replLog`), `id` is the instance and `element` is the FQN of the
 * element inside the instance's element (`app.db.replLog`).
 */
export interface DeploymentEndpoint {
  /** Deployment id of the node or instance, e.g. 'prod.eu.vm1' */
  id: string;
  /** FQN of the nested element when the endpoint steps into the instance's element */
  element?: string;
}

/**
 * Information about a deployment node, addressed by its LikeC4 deployment id.
 *
 * `title`, `summary`, `description`, `technology`, `tags`, `links`,
 * `metadata` and `style` are the node's effective values, the way LikeC4
 * builds its model: the defaults of the node's kind (see
 * {@link DeploymentNodeInfo.fromSpecification}), overridden or extended by
 * the declaration, then merged with every `extend <node>` block of the node.
 * `fromSpecification`, `declared` and `extendedBy` tell where they come from.
 * Strings are normalized as for {@link ElementInfo.technology}.
 */
export interface DeploymentNodeInfo {
  /** Deployment id: the parent's id + `.` + name, e.g. 'prod.eu.vm1' */
  id: string;
  /** Local name, e.g. 'vm1' */
  name: string;
  /** Deployment node kind as written, e.g. 'host' */
  kind: string;
  /** Deployment id of the parent node, undefined for root nodes */
  parentId?: string;
  /**
   * Title as LikeC4 computes it: the node's own when it has one (an empty
   * one stays `''`), otherwise the title of its kind, otherwise the node
   * name; an own title equal to the node name is replaced by the kind title
   * when the kind has one.  Always defined.
   */
  title: string;
  /** Summary: the node's own, otherwise the summary of its kind */
  summary?: string;
  /** Description: the node's own, otherwise the description of its kind */
  description?: string;
  /** Technology: the node's own (body property), otherwise the technology of its kind */
  technology?: string;
  /**
   * Effective tags: the node's own — or, when it has none, those of its kind
   * — then those of each `extend` block in merge order (see
   * {@link DeploymentNodeInfo.extendedBy}), then the tags of its kind
   * appended, without duplicates.
   */
  tags?: string[];
  /**
   * Effective links: the node's own — or, when it has none, those of its
   * kind — then those of each `extend` block in merge order, merged as for
   * {@link ElementInfo.links}.
   */
  links?: Array<{ url: string; label?: string }>;
  /**
   * Effective metadata: the node's own, then each `extend` block in merge
   * order, normalized and merged as for {@link ElementInfo.metadata}.
   */
  metadata?: MetadataMap;
  /**
   * Effective style: the node's own style overrides its kind's style, then
   * the selected project's presentation fills missing fields on bound reads.
   * Authored icons and opacity keep their written form.
   */
  style?: ElementStyle;
  /**
   * The specification declaration of the node's kind and the defaults it
   * writes; absent when no specification declares the kind.
   */
  fromSpecification?: DeploymentNodeKindDefaults;
  /** Tags, links and metadata written in the node's own declaration body */
  declared: ElementDecorations;
  /**
   * Every `extend <node> { ... }` block whose target is exactly this node,
   * in the order LikeC4 merges them (files sorted as for
   * {@link ElementInfo.extendedBy}, then source order within a file).
   */
  extendedBy: ExtendContribution[];
  /** Deployment ids of the direct child nodes, including those declared in `extend` blocks */
  children: string[];
  /** Deployment ids of the instances directly in this node, including those declared in `extend` blocks */
  instances: string[];
  /**
   * File of the declaration — the key passed to `LikeC4Mutator.fromFiles`,
   * or the `file` given to `WorkspaceIndex`.  Absent when the document was
   * indexed without a name.
   */
  file?: string;
  /** Position of the declaration in its file */
  sourceRange: SourceRange;
}

/**
 * Information about an instance of a logical element in a deployment node
 * (`instanceOf <element>`), addressed by its LikeC4 deployment id.
 *
 * The instance's own values take precedence over the effective values of its
 * logical element (see {@link ElementInfo}). Summary and description are
 * inherited independently. On bound reads, inherited technology includes any
 * inference from the logical element's source project. Flat reads inherit the
 * element's authored or kind technology. Strings are normalized as for
 * {@link ElementInfo.technology}. Instances cannot be extended.
 */
export interface DeploymentInstanceInfo {
  /** Deployment id: the parent node's id + `.` + name, e.g. 'prod.eu.vm1.api' */
  id: string;
  /**
   * Local name: the explicit one (`name = instanceOf ...`), otherwise the
   * last segment of the `instanceOf` reference as written
   */
  name: string;
  /** Deployment id of the node that holds the instance */
  parentId: string;
  /** FQN of the element the instance deploys, e.g. 'shop.api' */
  element: string;
  /** Title: the instance's own (an empty one stays `''`), otherwise the element's title.  Always defined. */
  title: string;
  /** Summary: the instance's own, otherwise the element's summary */
  summary?: string;
  /** Description: the instance's own, otherwise the element's description */
  description?: string;
  /** Technology: the instance's own, otherwise the element's technology */
  technology?: string;
  /** Effective tags: the instance's own, then the element's tags, without duplicates */
  tags?: string[];
  /** Links: the instance's own, otherwise the element's links */
  links?: Array<{ url: string; label?: string }>;
  /**
   * Metadata: the instance's own map, otherwise the element's map — an own
   * map replaces the element's whole map, keys are not merged
   */
  metadata?: MetadataMap;
  /**
   * Effective style: the instance's own style overrides fields of its
   * logical element's effective style. This includes the selected project's
   * presentation on bound reads. Authored icons and opacity keep their written form.
   */
  style?: ElementStyle;
  /** Tags, links and metadata written in the instance's own body */
  declared: ElementDecorations;
  /**
   * File of the declaration — the key passed to `LikeC4Mutator.fromFiles`,
   * or the `file` given to `WorkspaceIndex`.  Absent when the document was
   * indexed without a name.
   */
  file?: string;
  /** Position of the declaration in its file */
  sourceRange: SourceRange;
}

/**
 * Information about a relationship of the deployment model.
 *
 * The effective values follow LikeC4's computed model: the relationship's
 * own values, with the defaults of its kind (see
 * {@link DeploymentRelationshipInfo.fromSpecification}) where it has none.
 * A description or technology written on the relation line is ignored, as
 * LikeC4 ignores it; only body properties count.  Deployment relationships
 * cannot be extended.  Strings are normalized as for
 * {@link ElementInfo.technology}.
 */
export interface DeploymentRelationshipInfo {
  /** Source endpoint; for a relationship written without a source, the enclosing node or instance */
  source: DeploymentEndpoint;
  /** Target endpoint */
  target: DeploymentEndpoint;
  /** Relationship kind as written: `a -[calls]-> b` or `a .calls b` */
  kind?: string;
  /** Whether the relationship is bidirectional (`<->`, `-[k]<->`) */
  bidirectional: boolean;
  /**
   * Title, as LikeC4 computes it: its own (written after the target, else
   * in the body), otherwise the title of its kind; an empty own title is no
   * title, also when the kind declares one
   */
  title?: string;
  /** Description: the body `description` property, otherwise the description of its kind */
  description?: string;
  /**
   * Technology: the body `technology` property when non-empty, otherwise the
   * technology of its kind
   */
  technology?: string;
  /**
   * Effective tags: those of its kind, then its own — those written on the
   * relation line, or else those of its body — without duplicates
   */
  tags?: string[];
  /** Links: its own, otherwise those of its kind */
  links?: Array<{ url: string; label?: string }>;
  /** Metadata: its first `metadata { ... }` block, normalized as for {@link ElementInfo.metadata} */
  metadata?: MetadataMap;
  /**
   * Effective style: the style of its kind overridden field by field by its
   * own `style { ... }` block, values as written.  A bidirectional
   * relationship always has a `tail`, as LikeC4 computes it: the one
   * written, otherwise its `head`, otherwise `'normal'`.
   */
  style?: RelationshipStyle;
  /**
   * The specification declaration of the relationship's kind, the defaults
   * it writes and its style; absent when the relationship has no kind or no
   * specification declares it.
   */
  fromSpecification?: KindDefaults & { style?: RelationshipStyle };
  /** Tags, links and metadata written in the relationship itself */
  declared: ElementDecorations;
  /**
   * File of the relationship — the key passed to `LikeC4Mutator.fromFiles`,
   * or the `file` given to `WorkspaceIndex`.  Absent when the document was
   * indexed without a name.
   */
  file?: string;
  /** Position of the relationship in its file */
  sourceRange: SourceRange;
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

/** The three view types of LikeC4. */
export type ViewType = 'element' | 'dynamic' | 'deployment';

/**
 * The address of an authored unnamed element view: its loaded `file` and its
 * 1-based `occurrence` among the authored unnamed element views of that
 * file, in source order, over the whole file.  Not stable across edits:
 * creating, removing or moving an unnamed view of the file, or changing its
 * folder, renumbers the file.
 */
export interface ViewAddress {
  file: string;
  occurrence: number;
}

/**
 * Selects one existing authored view: a view id, or the address of an
 * unnamed element view (see {@link ViewAddress}).
 */
export type ViewSelector = string | ViewAddress;

/**
 * A reference written in a view, with what it resolves to as LikeC4 scopes
 * it at that place: an element FQN (element and dynamic views), a
 * deployment target or a logical element (deployment views, the
 * `LinkedTarget` shape), or a view id (`navigateTo`, `extends`).
 */
export interface ViewReference<T = string> {
  /** The reference as written, e.g. 'app.api'; empty when the parser recovered no reference (`include ->`) */
  text: string;
  /** The resolved target; `null` when the reference does not resolve (unknown or ambiguous name, wrong target type) */
  target: T | null;
}

/**
 * A Markdown-or-string value as LikeC4 parses it: `{ md }` for a Markdown
 * string (`'''...'''`), `{ txt }` for a plain string; the text dedented and
 * trimmed.
 */
export type ViewText = { md: string } | { txt: string };

/** The direction keywords of `autoLayout`. */
export type ViewLayoutDirection = 'TopBottom' | 'BottomTop' | 'LeftRight' | 'RightLeft';

/** The edge routing keywords (`EdgeRoutingValue`): of a view's `routing` property and of an `autoLayout` rule. */
export type ViewRouting = 'spline' | 'ortho';

/** The values of an `autoLayout` rule. */
export interface ViewAutoLayout {
  /** Direction keyword as written */
  direction: ViewLayoutDirection;
  /** Rank spacing, when written */
  rankSep?: number;
  /** Node spacing, when written (only after a rank spacing) */
  nodeSep?: number;
  /** Edge routing, when written (LikeC4 applies the last `autoLayout`'s when the view has no `routing` property) */
  routing?: ViewRouting;
}

/**
 * The rule kinds beyond include / exclude / autoLayout: `style`, `group`,
 * `rank`, `globalPredicate`, `globalStyle`, `includeAncestors`.  Once
 * reported as opaque positions, they are now read structurally (see the
 * per-kind fields of {@link ViewRuleInfo}); the name is kept.
 */
export type ViewOpaqueRuleKind = 'style' | 'group' | 'rank' | 'globalPredicate' | 'globalStyle' | 'includeAncestors';

/** The display variants of a dynamic view (`DynamicViewDisplayVariantValue`). */
export type ViewVariant = 'diagram' | 'sequence';

/** A view's `order` property: the literal as written and whether LikeC4 applies it (see {@link ViewInfo.order}). */
export interface ViewOrder {
  value?: number;
  inModel: boolean;
}

/** The values of a `rank` rule (`RankValue`). */
export type ViewRankValue = 'same' | 'min' | 'max' | 'source' | 'sink';

/** The type of a global definition: the predicate namespace holds predicate groups of both kinds, the style namespace global styles and style groups. */
export type GlobalType = 'predicateGroup' | 'dynamicPredicateGroup' | 'style' | 'styleGroup';

/**
 * A `global predicate` / `global style` reference: the name as written, and
 * the definition it resolves to — a predicate group for an element view's
 * `global predicate`, a dynamic predicate group for a dynamic view's, a
 * global style or style group for `global style`; `null` when no
 * definition of such a type has the name (names are case-sensitive).
 */
export type ViewGlobalReference = ViewReference<{ type: GlobalType; name: string }>;

/**
 * A target of a `style` or `rank` rule (or of a global style): its source
 * text and its element expression, references resolved as at the place of
 * the rule (a view's scope; deployment references in deployment views).
 */
export interface ViewRuleTarget {
  /** The target's source text */
  text: string;
  sourceRange: SourceRange;
  expression: ViewElementExpression;
}

/** The kind of a view rule. */
export type ViewRuleKind = 'include' | 'exclude' | 'autoLayout' | ViewOpaqueRuleKind;

/** A relationship kind written in a predicate or a step, with the form it is written in: `-[kind]->` (`bracket`) or `.kind` (`dot`). */
export interface ViewRelationKind {
  /** Kind name as written */
  name: string;
  form: 'bracket' | 'dot';
}

/**
 * An element expression of a view predicate.  Kind and tag names are
 * reported without `#`.
 * - `wildcard`: `*`
 * - `element`: an element reference (a deployment reference in deployment
 *   views) with its selector — `children` (`.*`), `descendants` (`.**`),
 *   `expanded` (`._`) — or none
 * - `elementKind` / `elementTag`: `element.kind = k`, `element.tag != #t`
 */
export type ViewElementExpression =
  | { type: 'wildcard' }
  | {
      type: 'element';
      ref: ViewReference | ViewReference<LinkedTarget>;
      selector?: 'children' | 'descendants' | 'expanded';
    }
  | { type: 'elementKind'; operator: '=' | '!='; kind: string }
  | { type: 'elementTag'; operator: '=' | '!='; tag: string };

/**
 * A relation expression of a view predicate; each endpoint is an element
 * expression.
 * - `direct`: `a -> b`, `a <-> b`, `a -[k]-> b`, `a .k b`
 * - `incoming`: `-> b`
 * - `outgoing`: `a ->`, `a <->`, `a -[k]->`, `a .k`
 * - `inOut`: `-> a ->`
 */
export type ViewRelationExpression =
  | {
      type: 'direct';
      source: ViewElementExpression;
      target: ViewElementExpression;
      kind?: ViewRelationKind;
      bidirectional: boolean;
    }
  | { type: 'incoming'; target: ViewElementExpression }
  | { type: 'outgoing'; source: ViewElementExpression; kind?: ViewRelationKind; bidirectional: boolean }
  | { type: 'inOut'; element: ViewElementExpression };

/**
 * A leaf of a `where` condition: `tag`, `kind` or `metadata.<key>`, on a
 * relation optionally of its `source` or `target` (`source.tag is #t`).
 */
export interface ViewWhereLeaf {
  field: 'tag' | 'kind' | 'metadata';
  /** The relation endpoint the leaf tests, for the participant variants */
  participant?: 'source' | 'target';
  /** Metadata key */
  key?: string;
  /** Operator as written; absent for a metadata key without a value */
  operator?: '=' | '!=' | 'is' | 'is not';
  /** Tag or kind name (without `#`), or the metadata value (a string, or a boolean when written as `true` / `false`) */
  value?: string | boolean;
}

/** A `where` condition tree: `and` / `or` operands in source order, `not`, and leaves. */
export type ViewWhereCondition =
  | { and: ViewWhereCondition[] }
  | { or: ViewWhereCondition[] }
  | { not: ViewWhereCondition }
  | ViewWhereLeaf;

/**
 * The properties written in a `with { ... }` block.  A repeated property
 * reads as its last occurrence; an element block's `summary` is read as
 * its `description`, as LikeC4 does.  Style values are reported as written
 * (opacity as `'40%'`, size tokens and icon paths unchanged).
 */
export interface ViewWithProperties {
  title?: string;
  description?: ViewText;
  technology?: string;
  notation?: string;
  notes?: ViewText;
  /** Element `with`: any view; relation `with`: a dynamic view */
  navigateTo?: ViewReference;
  /** Element style fields for an element predicate, relationship style fields for a relation predicate */
  style?: ElementStyle | RelationshipStyle;
  /** Relation predicates only (an element predicate's `multiple` is a style field) */
  multiple?: boolean;
}

/**
 * One item of an include or exclude rule, in source order (a trailing comma
 * adds no item).  On a file with syntax errors an item can be incomplete:
 * - a relation without its element (`->`, `-> ->`) reads as `incoming` or
 *   `inOut` whose element has an empty reference `text` and a `null` target;
 * - a `not` without its operand is left out of `where`, as is a `not`, `and`
 *   or `or` that keeps no operand; `where` is absent when nothing remains.
 *
 * `text` shows what is written.
 */
export interface ViewPredicateItem {
  /** The item's source text */
  text: string;
  sourceRange: SourceRange;
  expression: ViewElementExpression | ViewRelationExpression;
  /** The `where` condition, when written */
  where?: ViewWhereCondition;
  /** The `with { ... }` properties, when written */
  with?: ViewWithProperties;
}

/**
 * One rule of a view (or of a group inside it), in source order.  Its
 * address is {@link ViewRuleAddress}: `index` plus, optionally, `text` as a
 * guard.  Per kind:
 * - `include` / `exclude`: `items`;
 * - `autoLayout`: `autoLayout`;
 * - `style`: `targets`, `style` (the fields as written: opacity `'40%'`,
 *   size tokens and icon paths unchanged) and
 *   `notation` (single line);
 * - `group`: `title`, `color`, `border`, `opacity` as written, and its
 *   `rules` (predicates, global predicates, groups) recursively;
 * - `rank`: `value` when written (LikeC4 uses `same` otherwise) and
 *   `targets`;
 * - `includeAncestors`: `value`, its boolean;
 * - `globalPredicate` / `globalStyle`: `global`, the name and what it
 *   resolves to.
 */
export interface ViewRuleInfo {
  /** 0-based position in the enclosing list: the view's rule list, or the group's rules */
  index: number;
  /** Address: `[i]` at the top level of the view, `[i, j]` for rule `j` of the group at `i`, and so on */
  path: number[];
  kind: ViewRuleKind;
  /** Exact source text of the rule */
  text: string;
  sourceRange: SourceRange;
  /** `include` / `exclude`: the predicate items */
  items?: ViewPredicateItem[];
  /** `autoLayout`: its values */
  autoLayout?: ViewAutoLayout;
  /** `style`, `rank`: the targets in order */
  targets?: ViewRuleTarget[];
  /** `style`: the style fields as written */
  style?: ElementStyle;
  /** `style`: the notation, when written */
  notation?: string;
  /** `group`: the title, when written */
  title?: string;
  /** `group`: `color` as written */
  color?: string;
  /** `group`: `border` as written */
  border?: string;
  /** `group`: `opacity` as written (`'20%'`) */
  opacity?: string;
  /** `group`: effective color, border and opacity in the selected project. */
  effectiveStyle?: Pick<Required<ElementStyle>, 'color' | 'border' | 'opacity'>;
  /** `group`: its rules in source order */
  rules?: ViewRuleInfo[];
  /** `rank`: the value when written; `includeAncestors`: its boolean */
  value?: ViewRankValue | boolean;
  /** `globalPredicate`, `globalStyle`: the name and the definition it resolves to */
  global?: ViewGlobalReference;
}

/** The body of a dynamic step (`{ ... }` after it).  Style values as written. */
export interface ViewStepBody {
  /** Overrides the title written after the target */
  title?: string;
  description?: ViewText;
  technology?: string;
  notes?: ViewText;
  notation?: string;
  /** A dynamic view */
  navigateTo?: ViewReference;
  /** `color`, `line`, `head`, `tail` */
  style?: RelationshipStyle;
}

/**
 * One interaction of a dynamic view: a single step, or one segment of a
 * chain.  `source` and `target` are meant as LikeC4 means them (the
 * element the interaction goes from and the one it goes to): for
 * `a <- b` the source is `b`.
 */
export interface ViewStepInfo {
  source: ViewReference;
  target: ViewReference;
  /**
   * As LikeC4 parses it: `backward` for `a <- b`, and for a chain segment
   * that returns to the element it came from (its written arrow stays `->`)
   */
  direction: 'forward' | 'backward';
  /** The connector as written: `->`, `<-`, `-[kind]->` or `.kind` */
  arrow: string;
  kind?: ViewRelationKind;
  /** The title written after the target */
  title?: string;
  body?: ViewStepBody;
  /** Effective presence for a leaf exposed through a flow body. */
  inModel?: boolean;
  /**
   * Position in LikeC4's step sequence, as in its step ids
   * `step-NN[:par.MM]`: `step` is `NN` (1-based; a stage-6 block takes one
   * number), `parallel` is `MM` inside a `par` block.  Absent when LikeC4's
   * parse drops the step (an endpoint that does not resolve, a chain after a
   * backward step, a statement of a block LikeC4 drops) or when the
   * step is inside a flow beyond legacy numbering
   */
  sequence?: { step: number; parallel?: number };
  /** 0-based segment number inside a chain; absent for a single step */
  segment?: number;
  /**
   * Exact source text of a step or chain segment, including whitespace.
   * In `a -> b -> c`, segment 0 is `a -> b`. A later segment starts at the
   * previous segment's end, so segment 1 is ` -> c` with the leading space.
   * Use this string verbatim as an address guard for the segment.
   */
  text: string;
  sourceRange: SourceRange;
}

/** Fields shared by every step statement. */
export interface ViewStepStatementBase {
  /** Written address in the view, with one index per enclosing statement or part. */
  path: number[];
  /** Exact source text of the statement */
  text: string;
  sourceRange: SourceRange;
  /** Effective presence on a statement exposed through a flow body. */
  inModel?: boolean;
}

/** A recovered flow block and its written body or ordered parts. */
export interface ViewFlowInfo extends ViewStepStatementBase {
  keyword: string;
  title?: string;
  inModel: boolean;
  statements: ViewStepStatementInfo[];
  parts: ViewFlowPartInfo[];
}

/** A branch of an alternative or one part of a try statement. */
export interface ViewFlowPartInfo {
  keyword: string;
  path: number[];
  title?: string;
  inModel: boolean;
  /** Exact keyword-to-brace source, available when both boundaries were recovered. */
  text?: string;
  sourceRange?: SourceRange;
  statements: ViewStepStatementInfo[];
}

/**
 * A step statement of a dynamic view, in source order.  Its address is
 * {@link ViewStepAddress}.
 * - `step`: a single step
 * - `chain`: `a -> b -> c`, its segments in order
 * - `parallel`: a `par` / `parallel` block with its statements; `inModel`
 *   is false when the block contributes no LikeC4 step (an empty block, or
 *   one holding only blocks LikeC4 discards) — LikeC4 drops it
 * - `opaque`: a stage-6 block (`opt`, `loop`, `alt`, `try` with its
 *   `catch` / `finally`, `break`, or a stray `if` / `when` / `else`).
 *   The `flow` tree exposes its inner written addresses and computed presence.
 */
export type ViewStepStatementInfo =
  | (ViewStepStatementBase & { type: 'step'; step: ViewStepInfo })
  | (ViewStepStatementBase & { type: 'chain'; segments: ViewStepInfo[] })
  | (ViewStepStatementBase & {
      type: 'parallel';
      /** Keyword as written; new blocks are written as `par` */
      keyword: 'par' | 'parallel';
      title?: string;
      inModel: boolean;
      statements: ViewStepStatementInfo[];
    })
  | (ViewStepStatementBase & { type: 'opaque'; keyword: string; inModel: boolean; flow?: ViewFlowInfo });

/**
 * A view declaration.  Values are the view's own (not inherited through
 * `extends`), as LikeC4 parses them; absent fields mean the view declares
 * none.
 */
export interface ViewInfo {
  /** Declared id; `null` for an unnamed element view, which is selected by its `address` */
  id: string | null;
  /** Unnamed element views only: the view's address (see {@link ViewAddress}) */
  address?: ViewAddress;
  type: ViewType;
  /** `view ... of X`: X as written and resolved */
  of?: ViewReference;
  /** `view ... extends P`: P as written and resolved to an element view */
  extends?: ViewReference;
  /** Own title, single line, without the folder prefix LikeC4 adds */
  title?: string;
  description?: ViewText;
  /** Own tags, unique, in the order LikeC4's parse returns them */
  tags?: string[];
  links?: Array<{ url: string; label?: string }>;
  /** Folder string of the enclosing `views` block */
  folder?: string;
  /** File the view is declared in */
  file: string;
  sourceRange: SourceRange;
  /** False for a declaration without a body: LikeC4 builds no view from it */
  inModel: boolean;
  /**
   * The view's own `order` (the first one written): `value` is the numeric
   * literal as written (`-1`, `1.5`; absent when none is written after the
   * keyword), `inModel` whether LikeC4 applies it — a negative (`order -1`)
   * or non-integer value is a LikeC4 error that drops the property
   */
  order?: ViewOrder;
  /** The view's own `routing` property (the first one written); not the routing LikeC4 derives from the last `autoLayout` */
  routing?: ViewRouting;
  /** A declared view's routing with its last layout rule and project default applied. */
  effectiveRouting?: ViewRouting;
  /** Dynamic views: the `variant` property (the first one written) */
  variant?: ViewVariant;
  /** Rules in source order (for dynamic views, without the steps) */
  rules: ViewRuleInfo[];
  /** Dynamic views only: step statements in source order */
  steps?: ViewStepStatementInfo[];
}

/**
 * Why LikeC4 generates a view: the implicit view of an element (the
 * project's `implicitViews` setting), or the `index` LikeC4 adds when no
 * authored `index` survives parsing.
 */
export type ComputedViewProvenance =
  | { kind: 'implicit'; element: string }
  | { kind: 'generated-index' };

/**
 * A view LikeC4 generates for a project: a view of LikeC4's parsed model
 * with no source document.  It has no file, source range, address, rules or
 * graph; it cannot be selected by a write.
 */
export interface ComputedViewInfo {
  id: string;
  type: ViewType;
  /** The title as LikeC4's parsed model gives it (`Landscape view`, `Auto / <element title>`) */
  title: string | null;
  provenance: ComputedViewProvenance;
}

/**
 * A `views [folder] { … }` block.  It is addressed by its file and its
 * `index` among the `views` blocks of that file.
 */
export interface ViewsBlockInfo {
  /** File the block is written in */
  file: string;
  /** 0-based position among the `views` blocks of its file */
  index: number;
  /** The folder as LikeC4 reads it (single line); absent when none is written or it is blank */
  folder?: string;
  /**
   * The shared styles (`style`, `global style`) in source order, with paths
   * `[i]`: LikeC4 applies them before the own rules of each element and
   * dynamic view of the block, and not to its deployment views.  Their
   * references resolve as LikeC4 scopes a `views` block: an element, then a
   * deployment node, then an instance (`target` in the deployment-target
   * shape)
   */
  styles: ViewRuleInfo[];
  /** The ids of the views the block declares, in source order; `null` for an unnamed element view */
  views: Array<string | null>;
  sourceRange: SourceRange;
}

/** Fields of every global definition. */
export interface GlobalDefinitionInfo {
  /** The name as written (case-sensitive, project-wide) */
  name: string;
  /** File the definition is written in */
  file: string;
  sourceRange: SourceRange;
  /**
   * How many definitions of the workspace have this name in its namespace —
   * predicate groups of both kinds share one, global styles and style
   * groups another.  More than one is a LikeC4 `Duplicate …` error: LikeC4
   * keeps one of them, and a write addressing the name is rejected as
   * ambiguous
   */
  declarationCount: number;
}

/**
 * A predicate group or a dynamic predicate group: its predicates in source
 * order, as view rules (`include` / `exclude`; `include` only in a dynamic
 * group) with paths `[i]`.  Empty when written without predicates (LikeC4
 * then drops the group and ignores references to it).
 */
export interface GlobalPredicateGroupInfo extends GlobalDefinitionInfo {
  predicates: ViewRuleInfo[];
}

/** A global style: its targets, style fields as written and notation, as a view `style` rule. */
export interface GlobalStyleInfo extends GlobalDefinitionInfo {
  targets: ViewRuleTarget[];
  style: ElementStyle;
  notation?: string;
}

/** A style group: its `style` rules in source order, with paths `[i]`. */
export interface GlobalStyleGroupInfo extends GlobalDefinitionInfo {
  styles: ViewRuleInfo[];
}

/**
 * The global definitions of every `global { }` block, each list in LikeC4
 * document order, then source order.  References inside them resolve as
 * LikeC4 scopes `global { }`: an element in the document scope, then a
 * deployment node, then an instance (`target` in the deployment-target
 * shape).
 */
export interface GlobalsInfo {
  predicateGroups: GlobalPredicateGroupInfo[];
  dynamicPredicateGroups: GlobalPredicateGroupInfo[];
  styles: GlobalStyleInfo[];
  styleGroups: GlobalStyleGroupInfo[];
}

/**
 * Address of a rule (D178): `index` alone addresses a rule of the view's
 * top level; `path` reaches any depth (`[i]`, `[i, j]` for rule `j` of the
 * group at `i`, …).  When both are given they must name the same rule.
 * `text`, when given, must equal the rule's source text.
 */
export interface ViewRuleAddress {
  index?: number;
  path?: number[];
  text?: string;
}

/** Type of a top-level block a block operation reads, adds, removes or addresses. */
export type BlockType = 'specification' | 'model' | 'deployment' | 'views' | 'global';

/**
 * Address of a top-level block: its file and `index`, the 0-based position
 * among the blocks of the operation's type in that file, in source order.
 * The index is counted on the sources as they are when the call is made;
 * in `mutations.json`, on the sources after the previous mutations of the
 * same application.
 */
export interface BlockAddress {
  file: string;
  index: number;
}

/** One top-level block of a file. */
export interface BlockInfo {
  type: BlockType;
  /** File the block is written in */
  file: string;
  /** 0-based position among the blocks of its type in its file, in source order */
  index: number;
  sourceRange: SourceRange;
  /** Of a `views` block: the folder as LikeC4 reads it (single line); absent when none is written or it is blank */
  folder?: string;
}

/**
 * Address of a `views` block (D179, P11): its file and its 0-based position
 * among the `views` blocks of that file — the general {@link BlockAddress}.
 */
export type ViewsBlockAddress = BlockAddress;

/**
 * Address of a shared style of a `views` block (P11): its 0-based position
 * among the block's shared styles; `text`, when given, must equal its
 * source text.
 */
export interface ViewsBlockStyleAddress {
  index: number;
  text?: string;
}

/**
 * Address of a step statement: its path, a segment number inside a chain,
 * and optionally the source text of the statement (or segment), which must
 * match.
 */
export interface ViewStepAddress {
  path: number[];
  segment?: number;
  text?: string;
}

/** Address of a flow statement or part, with an optional exact source guard. */
export type ViewFlowAddress = Pick<ViewStepAddress, 'path' | 'text'>;

/** Result of a view write. */
export interface ViewWriteResult {
  /** Files whose text changed, without duplicates.  Describes the in-memory state: nothing is written to disk. */
  changedFiles: string[];
}

/** Options of `moveView` (lc4m-59 US-6). */
export interface MoveViewOptions {
  /** Choose another editable file by file or block. When both are given their files must agree. */
  file?: string;
  /** An existing views block of that file. Its folder applies and must match any explicit folder. */
  block?: BlockAddress;
  /**
   * The folder of the destination `views` block: omitted keeps the
   * effective folder of the view's current block; `null`, `''` or a blank
   * folder mean a block without folder
   */
  folder?: string | null;
}

/** Result of `moveView`: the changed files and, for an unnamed view, its address after the move. */
export interface MoveViewResult extends ViewWriteResult {
  address?: ViewAddress;
}

/** Result of a write of a global definition or of a rule inside one. */
export interface GlobalWriteResult {
  /** Files whose text changed, without duplicates.  Describes the in-memory state: nothing is written to disk. */
  changedFiles: string[];
}

/** A flow or part implicitly removed during cleanup, addressed before the edit. */
export interface ImplicitFlowRemoval {
  kind: string;
  view: string;
  path: number[];
}

export interface ViewFlowRemovalResult extends ViewWriteResult {
  /** Present only when cleanup removed at least one flow or part. */
  implicitFlowRemovals?: ImplicitFlowRemoval[];
}

/** Result of moving a part, with pre-edit paths for any cleanup. */
export type ViewFlowPartMoveResult = ViewFlowRemovalResult;

/** Result of a step move or removal. */
export interface ViewStepWriteResult extends ViewFlowRemovalResult {
  /** Pre-write paths of the `par` blocks removed because the write left them empty */
  removedParallelBlocks: number[][];
}

// ---------------------------------------------------------------------------
// Metadata occurrences (lc4m-15.79)
// ---------------------------------------------------------------------------

/**
 * The selector each key of a {@link MetadataOwner} takes: the selector of
 * that construct's existing update (lc4m-15.79 Public operations, ИНВ-10).
 */
export interface MetadataOwnerSelectors {
  /** FQN of the element: the declaration in the first file holding it, in load order */
  element: string;
  /** One authored extension of an element; only that block's own body */
  elementExtend: ElementExtendSelector;
  /** One model relationship */
  relationship: RelationshipSelector;
  /** One authored relationship extension; `shared` is the write's consent for several recipients */
  relationshipExtend: RelationshipExtendSelector;
  /** Deployment ID of the node */
  deploymentNode: string;
  /** One authored deployment node extension; only that block's own body */
  deploymentExtend: DeploymentExtendSelector;
  /** Deployment ID of the instance */
  deploymentInstance: string;
  /** One deployment relationship */
  deploymentRelationship: DeploymentRelationshipSelector;
}

/** A key of a {@link MetadataOwner}. */
export type MetadataOwnerKey = keyof MetadataOwnerSelectors;

/**
 * The construct whose metadata blocks a metadata occurrence read or write
 * works on: an object with exactly one key of {@link MetadataOwnerSelectors}
 * (lc4m-15.79 Public operations, ИНВ-10).
 */
export type MetadataOwner = {
  [K in MetadataOwnerKey]: { [P in K]: MetadataOwnerSelectors[K] } & { [P in Exclude<MetadataOwnerKey, K>]?: never };
}[MetadataOwnerKey];

/**
 * How a metadata occurrence write lays out its value (lc4m-15.79 US-6, US-8):
 * `preserve` keeps the selected attribute's form, `array` writes one array
 * literal, `repeat` writes one attribute per value.
 */
export type MetadataGrouping = 'preserve' | 'array' | 'repeat';

/** One attribute of a metadata block: its key and its 1-based occurrence among the attributes with that key (lc4m-15.79 US-8). */
export interface MetadataAttributeAnchor {
  key: string;
  occurrence: number;
}

/** Where an `insert` places its attributes: exactly one of `before` and `after` (lc4m-15.79 US-8). */
export type MetadataInsertPosition =
  | { before: MetadataAttributeAnchor; after?: never }
  | { after: MetadataAttributeAnchor; before?: never };

/** A value a metadata occurrence write supplies: one text or Boolean, or a non-empty list of them (lc4m-15.79 US-6). */
export type MetadataOccurrenceValue = TextInput | boolean | Array<TextInput | boolean>;

/**
 * One edit of a metadata occurrence write (lc4m-15.79 US-6, US-7, US-8,
 * Public operations): `set` replaces, `remove` deletes, `insert` adds
 * attributes of `key` in the 1-based metadata block `block` of the owner.
 */
export type MetadataOccurrenceEdit =
  | {
    action: 'set';
    block: number;
    key: string;
    /** 1-based occurrence of the key in the block; without it, every occurrence as one group */
    occurrence?: number;
    value: MetadataOccurrenceValue;
    /** Default `preserve` */
    grouping?: MetadataGrouping;
    position?: never;
  }
  | {
    action: 'remove';
    block: number;
    key: string;
    /** 1-based occurrence of the key in the block; without it, every occurrence */
    occurrence?: number;
    value?: never;
    grouping?: never;
    position?: never;
  }
  | {
    action: 'insert';
    block: number;
    key: string;
    occurrence?: never;
    value: MetadataOccurrenceValue;
    /** Default `preserve` */
    grouping?: MetadataGrouping;
    /** Default: the end of the block */
    position?: MetadataInsertPosition;
  };

/** The written form of a metadata value (lc4m-15.79 US-5, US-6). */
export type MetadataValueForm = 'text' | 'boolean' | 'array';

/** One attribute of a metadata block as written (lc4m-15.79 US-5). */
export interface MetadataSourceAttribute {
  key: string;
  /** 1-based occurrence among the attributes with this key in the same block */
  occurrence: number;
  /** The attribute, from its key to its value or separator */
  sourceRange: SourceRange;
  /**
   * The declared value: text as in {@link ElementDecorations.metadata}
   * (escapes decoded, whitespace not normalized), a Boolean or the items of
   * an array; absent when the parser recovered the attribute without a value
   */
  value?: string | boolean | string[];
  /** The value's written form; absent with `value` */
  form?: MetadataValueForm;
}

/** One metadata block of an owner's own body (lc4m-15.79 US-5). */
export interface MetadataSourceBlock {
  /** 1-based number among the metadata blocks of the body, in source order */
  block: number;
  file: string;
  sourceRange: SourceRange;
  /** Whether LikeC4 reads the block: only the first block of a body */
  read: boolean;
  /** Attributes in source order */
  attributes: MetadataSourceAttribute[];
}

/** Where a metadata subject is declared, in the text the report describes (lc4m-15.79 ИНВ-7, D12). */
export interface MetadataSubjectDeclaration {
  file: string;
  sourceRange: SourceRange;
}

/**
 * A construct whose effective metadata an owner's blocks contribute to,
 * identified as the existing read of its type identifies it, plus its
 * declaration (lc4m-15.79 ИНВ-7, D12).
 */
export type MetadataSubject = MetadataSubjectDeclaration & (
  | { type: 'element'; fqn: string }
  | { type: 'relationship'; sourceFqn: string; targetFqn: string; bidirectional: boolean; kind?: string; title?: string }
  | { type: 'deploymentNode'; id: string }
  | { type: 'deploymentInstance'; id: string }
  | {
    type: 'deploymentRelationship';
    source: DeploymentEndpoint;
    target: DeploymentEndpoint;
    bidirectional: boolean;
    kind?: string;
    title?: string;
  }
);

/** A subject with its effective metadata, as a read reports it (lc4m-15.79 ИНВ-7, US-5). */
export type MetadataSubjectEntry = MetadataSubject & {
  /** Whether the SDK model has the subject */
  present: boolean;
  /** Effective metadata as the existing read returns it; empty when absent or without metadata */
  metadata: MetadataMap;
};

/** A subject's effective metadata before and after a write (lc4m-15.79 ИНВ-7, US-9). */
export type MetadataSubjectChange = MetadataSubject & {
  /** Whether the SDK model has the subject */
  present: boolean;
  before: MetadataMap;
  after: MetadataMap;
  /** Whether `before` and `after` differ: key sets, JSON types, array items in order */
  changed: boolean;
};

/** Result of `getMetadataSource` (lc4m-15.79 US-5). */
export interface MetadataSourceInfo {
  /** One entry per subject of the owner, ordered by file, then position */
  subjects: MetadataSubjectEntry[];
  /** The metadata blocks of the owner's own body, in source order */
  blocks: MetadataSourceBlock[];
}

/** Result of `editMetadataOccurrence` (lc4m-15.79 US-9). */
export interface MetadataOccurrenceResult {
  /** Files whose text changed; empty for a no-op */
  changedFiles: string[];
  /** The edited block's number */
  block: number;
  /** Whether LikeC4 reads the edited block */
  blockRead: boolean;
  /** One entry per subject of the owner, ordered by file, then position */
  subjects: MetadataSubjectChange[];
}
