/**
 * Effective tags / links / metadata of an element whose declaration is
 * extended by `extend X { ... }` blocks.
 *
 * Mirrors LikeC4 1.60.0: the language-server document parser reads each
 * body (`parseTags`: tags without duplicates; `parseLinks`: links with
 * single-line labels; `getMetadata`: normalized values grouped per key), `MergedExtends.merge` accumulates
 * the `extend` contributions in document order and `MergedExtends.applyExtended`
 * merges them onto the declaration — the declaration always first.
 */
import {
  readMetadataBlock, readMetadataGrouped, readMetadataOccurrences,
  type DeclaredMetadataMap, type MetadataMap, type MetadataScalar, type MetadataSourceMap, type MetadataValues,
} from '../mutator/metadata-ops.js';
import { tagNameToken } from '../mutator/tag-list.js';
import type { CstNode } from 'langium';
import { toSingleLine } from './likec4-text.js';

/** Link as reported by the read API. */
export interface LinkValue {
  url: string;
  label?: string;
}

/** Tags, links and metadata of one body, or the merged result. */
export interface Decorations<Metadata = MetadataMap> {
  tags?: string[];
  links?: LinkValue[];
  metadata?: Metadata;
}

/**
 * One comma-separated group of a `Tags` node.  LikeC4 grammar:
 * `Tags: (values+=TagRef)+ ({infer Tags.prev=current} ',' (values+=TagRef)*)* ';'?`
 * — the body holds the last group, each group links to the one before it
 * through `prev`.
 */
interface TagsLike {
  values?: Array<{ $cstNode?: { text?: string }; $refText?: string }>;
  prev?: TagsLike;
}

/** Minimal structural view of an element or `extend` body. */
interface BodyLike {
  tags?: TagsLike;
  props?: unknown[];
}

/**
 * Read the tags, links and metadata of one body as LikeC4 does before
 * merging: tags of every comma group in LikeC4 order without duplicates;
 * links in source order, a label read as one line (`toSingleLine`), an
 * empty one dropped; metadata of the first `metadata { ... }` block with
 * values dedented and trimmed, empty values dropped, grouped per key.
 */
export function readContribution(body: unknown): Decorations {
  const out: Decorations = {};
  if (!body) return out;
  const b = body as BodyLike;

  const tags = readTagGroups(b).flat();
  if (tags.length > 0) out.tags = unique(tags);

  // LikeC4 `parseLinks`: a non-empty label is read with `toSingleLine`, an
  // empty one is dropped.
  const links = readLinks(b).map(({ url, label }): LinkValue =>
    label ? { url, label: toSingleLine(label) } : { url },
  );
  if (links.length > 0) out.links = links;

  const metaBody = firstMetadataBody(b);
  if (metaBody) {
    const metadata = readMetadataGrouped(metaBody);
    if (Object.keys(metadata).length > 0) out.metadata = metadata;
  }
  return out;
}

/**
 * Read tags, links and metadata of one body as declared (see
 * `ElementDecorations`): tags (of every comma group) and links in source
 * order, metadata of the first `metadata { ... }` block as written — the
 * last value of a repeated key, arrays kept as arrays.
 */
export function readDeclared(body: unknown): Decorations<DeclaredMetadataMap> {
  const out: Decorations<DeclaredMetadataMap> = {};
  if (!body) return out;
  const b = body as BodyLike;

  const tags = readTagGroups(b).reverse().flat();
  if (tags.length > 0) out.tags = tags;

  const links = readLinks(b);
  if (links.length > 0) out.links = links;

  const metaBody = firstMetadataBody(b);
  if (metaBody) {
    const metadata = readMetadataBlock(metaBody);
    if (Object.keys(metadata).length > 0) out.metadata = metadata;
  }
  return out;
}

/**
 * The first `metadata { ... }` block of a body — the only one LikeC4 reads
 * (`getMetadata(body.props.find(isMetadataProperty))`); later blocks are
 * ignored, even when the first one is empty.
 */
function firstMetadataBody(body: BodyLike): Parameters<typeof readMetadataBlock>[0] | undefined {
  return (body.props ?? []).find((p) => (p as { $type?: string }).$type === 'MetadataBody') as
    | Parameters<typeof readMetadataBlock>[0]
    | undefined;
}

/** Resolve the original source representatives of an instance's inherited metadata. */
export function effectiveMetadataSource(declaration: unknown, extensions: readonly unknown[]): MetadataSourceMap {
  const source = (body: unknown): MetadataSourceMap => {
    const meta = body && firstMetadataBody(body as BodyLike);
    return meta ? readMetadataOccurrences(meta) : Object.create(null);
  };
  return mergeMetadataContributions(source(declaration), extensions.map(source), (item) => item.value);
}

/**
 * The tags and links of an element or relationship once the defaults of its
 * kind apply, before any `extend` block (`MergedSpecification.toModelElement`
 * / `toModelRelation`): the kind's tags, then its own, without duplicates;
 * its own links, or the kind's when it has none.  Metadata is its own (a
 * kind declares none).
 *
 * @param own  - Contribution of the declaration (see {@link readContribution})
 * @param kind - Contribution of the kind's specification; undefined when no
 *               specification declares the kind
 */
export function applyKindDefaults(own: Decorations, kind: Decorations | undefined): Decorations {
  if (!kind) return own;
  const out: Decorations = { ...own };
  if (kind.tags?.length) out.tags = own.tags ? unique([...kind.tags, ...own.tags]) : [...kind.tags];
  if (!own.links && kind.links) out.links = kind.links.map((l) => ({ ...l }));
  return out;
}

/**
 * Merge the contributions of `extend` blocks (in LikeC4 merge order) onto
 * the declaration's own contribution.  Port of `MergedExtends.merge` +
 * `applyExtended`.
 *
 * @param declaration - The declaration's contribution, with the defaults of
 *                      its kind applied (see {@link applyKindDefaults})
 */
export function mergeContributions(declaration: Decorations, extensions: Decorations[]): Decorations {
  // MergedExtends.merge: accumulate every extend block of the element.
  let extTags: string[] = [];
  const extLinks: LinkValue[] = [];
  for (const ext of extensions) {
    if (ext.links) extLinks.push(...ext.links);
    if (ext.tags) extTags = unique([...extTags, ...ext.tags]);
  }

  // MergedExtends.applyExtended: the declaration comes first.
  const tags = declaration.tags?.length ? unique([...declaration.tags, ...extTags]) : extTags;
  const links = declaration.links?.length ? [...declaration.links, ...extLinks] : extLinks;
  const metadata = mergeMetadataContributions(declaration.metadata, extensions.map((ext) => ext.metadata), (value) => value);

  const out: Decorations = {};
  if (tags.length > 0) out.tags = tags;
  if (links.length > 0) out.links = links.map((l) => ({ ...l }));
  if (Object.keys(metadata).length > 0) out.metadata = metadata;
  return out;
}

/**
 * `MergedExtends.mergeMetadata`: a key new to `existing` is taken as is; a
 * key present in both gets the values of both without duplicates — a string
 * when one value remains, an array otherwise.
 */
function mergeMetadataContributions<T>(
  declaration: MetadataValues<T> | undefined,
  extensions: readonly (MetadataValues<T> | undefined)[],
  scalar: (value: T) => MetadataScalar,
): MetadataValues<T> {
  let extended: MetadataValues<T> = Object.create(null);
  for (const metadata of extensions) {
    if (metadata) extended = mergeMetadata(extended, metadata, scalar);
  }
  return declaration ? mergeMetadata(declaration, extended, scalar) : extended;
}

function mergeMetadata<T>(existing: MetadataValues<T>, incoming: MetadataValues<T>, scalar: (value: T) => MetadataScalar): MetadataValues<T> {
  const result: MetadataValues<T> = Object.create(null);
  for (const [key, value] of Object.entries(existing)) result[key] = Array.isArray(value) ? [...value] : value;
  for (const [key, incomingValue] of Object.entries(incoming)) {
    const existingValue = result[key];
    if (existingValue === undefined) {
      result[key] = Array.isArray(incomingValue) ? [...incomingValue] : incomingValue;
      continue;
    }
    const unique = new Map<MetadataScalar, T>();
    for (const item of [...toArray(existingValue), ...toArray(incomingValue)]) {
      const value = scalar(item);
      if (!unique.has(value)) unique.set(value, item);
    }
    const merged = [...unique.values()];
    result[key] = merged.length === 1 ? merged[0]! : merged;
  }
  return result;
}

/**
 * Tag names of every comma-separated group of the body, in the order LikeC4
 * `parseTags` visits them: the last group first, then each earlier one.
 * Reverse the result for source order.
 */
function readTagGroups(body: BodyLike): string[][] {
  const groups: string[][] = [];
  for (let group = body.tags; group; group = group.prev) {
    // The standalone parser does not resolve cross-references, so a tag's
    // name is the token LikeC4 reads as it: the TagRef's name token, which a
    // comment or a line break may part from its `#`.
    const names: string[] = [];
    for (const tagRef of group.values ?? []) {
      const name = tagRef?.$cstNode ? tagNameToken(tagRef.$cstNode as CstNode)?.text : tagRef?.$refText?.replace(/^#/, '');
      if (name !== undefined) names.push(name);
    }
    groups.push(names);
  }
  return groups;
}

function readLinks(body: BodyLike): LinkValue[] {
  const links: LinkValue[] = [];
  for (const rawProp of body.props ?? []) {
    const prop = rawProp as {
      $type?: string;
      value?: string;
      title?: string;
    };
    if (prop.$type !== 'LinkProperty' || typeof prop.value !== 'string' || prop.value === '') continue;
    const link: LinkValue = { url: prop.value };
    if (typeof prop.title === 'string') link.label = prop.title;
    links.push(link);
  }
  return links;
}

function toArray<T>(value: T | T[]): T[] {
  return Array.isArray(value) ? value : [value];
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
