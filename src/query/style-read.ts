/**
 * Structured style of elements, deployment nodes, instances and
 * relationships, read the way LikeC4 1.60.0 builds the data layer of its
 * model (language-server `parseElementStyle` / `parseStyleProps` and
 * `toRelationshipStyle`), without theme defaults:
 *
 * - an element body: the first `style { ... }` block, later properties
 *   overriding earlier ones, then a body-level `icon` property overriding
 *   `style.icon`;
 * - an element or deployment node kind: the first `style { ... }` block of the
 *   kind (a kind has no body-level `icon`);
 * - a relationship body: the first `style { ... }` block;
 * - a relationship kind: the style properties written directly in the kind
 *   (`color`, `line`, `head`, `tail`).
 *
 * Values are reported as written, with three exceptions that follow LikeC4:
 * an empty value is no value, a size alias is reported as its token
 * (`small` → `sm`), and `multiple` is a boolean.  Opacity keeps its written
 * form (`'40%'`); an icon is the library icon name or the value as written
 * (LikeC4 resolves relative paths and image aliases against the project, the
 * library does not).  A color written as a hex or rgb value inside a style
 * block is no theme or custom color and is ignored, as LikeC4 ignores it.
 */
import { LikeC4Styles, type LikeC4StyleDefaults } from '@likec4/core/styles';
import type { ElementStyle, RelationshipStyle } from '../mutator/codegen.js';
import { libraryIconNames } from '../parser/grammar.js';
import type { EffectiveProjectConfig } from '../workspace/config.js';

/** Structural view of a style property node. */
interface StylePropNode {
  $type?: string;
  key?: string;
  value?: unknown;
  themeColor?: string;
  customColor?: { $refText?: string };
  libicon?: { $refText?: string };
  props?: unknown[];
}

/** Authored icon candidate and its grammar branch, in precedence order. */
export interface IconCandidate {
  text: string;
  library: boolean;
}

/** LikeC4 `parseAstSizeValue`: the long aliases map to the short tokens. */
const SIZE_TOKENS: Readonly<Record<string, string>> = {
  xs: 'xs',
  sm: 'sm',
  md: 'md',
  lg: 'lg',
  xl: 'xl',
  xsmall: 'xs',
  small: 'sm',
  medium: 'md',
  large: 'lg',
  xlarge: 'xl',
};

const ELEMENT_SIZE_FIELDS: Readonly<Record<string, 'size' | 'padding' | 'textSize' | 'iconSize'>> = {
  ShapeSizeProperty: 'size',
  PaddingSizeProperty: 'padding',
  TextSizeProperty: 'textSize',
  IconSizeProperty: 'iconSize',
};

/**
 * Style of an element, deployment node or instance body: the first
 * `style { ... }` block, with a body-level `icon` property overriding its
 * icon.  Undefined when no field is set.
 *
 * @param props - The body's properties (`body.props`)
 */
export function readElementStyle(props: readonly unknown[] | undefined): ElementStyle | undefined {
  return readElementStyleSource(props).ownStyle;
}

/** The two written icon placements and the style applied by the declaration. */
export function readElementStyleSource(props: readonly unknown[] | undefined): {
  bodyIcon?: string;
  styleBlockIcon?: string;
  ownStyle?: ElementStyle;
} {
  const style = readElementStyleBlock(props);
  const iconProp = (props ?? []).find((p) => (p as StylePropNode).$type === 'IconProperty') as StylePropNode | undefined;
  const bodyIcon = iconProp && readIcon(iconProp);
  const styleBlockIcon = style.icon;
  const ownStyle = nonEmpty(bodyIcon ? { ...style, icon: bodyIcon } : style);
  return { bodyIcon, styleBlockIcon, ownStyle };
}

/**
 * Style of an element or deployment node kind: the first `style { ... }`
 * block of the kind declaration.  Undefined when no field is set.
 *
 * @param props - The kind declaration's properties (`props`)
 */
export function readKindElementStyle(props: readonly unknown[] | undefined): ElementStyle | undefined {
  return nonEmpty(readElementStyleBlock(props));
}

/** The first style block supplies icons from the last eligible property backwards. */
export function styleIconCandidates(props: readonly unknown[] | undefined): IconCandidate[] {
  return (elementStyleBlockProps(props) ?? []).slice().reverse().flatMap(raw => {
    const prop = raw as StylePropNode;
    const icon = prop.$type === 'IconProperty' && readIcon(prop);
    return icon ? [{ text: icon, library: prop.libicon !== undefined }] : [];
  });
}

/** The first body icon takes precedence over the style block. */
export function elementIconCandidates(props: readonly unknown[] | undefined): IconCandidate[] {
  const icons = styleIconCandidates(props);
  const body = props?.find(raw => (raw as StylePropNode).$type === 'IconProperty') as StylePropNode | undefined;
  const icon = body && readIcon(body);
  if (icon) icons.unshift({ text: icon, library: body.libicon !== undefined });
  return icons;
}

/** LikeC4's technology inference uses the first icon that the source project accepts. */
export function inferTechnologyFromIcons(
  candidates: readonly IconCandidate[],
  aliases: Readonly<Record<string, string>>,
  hasCustomIcon: ((name: string) => boolean) | undefined,
): string | undefined {
  const icon = candidates.find(({ text, library }) => {
    if (library) return libraryIconNames().has(text) || hasCustomIcon?.(text) === true;
    if (text.startsWith('@')) {
      const alias = text.split('/', 1)[0]!;
      return Object.hasOwn(aliases, alias) && !!aliases[alias];
    }
    return !text.startsWith('file:');
  });
  if (!icon?.library) return undefined;
  const technology = /^(?:aws|azure|gcp|tech):(.+)$/.exec(icon.text)?.[1];
  return technology?.replace(/-icon$/, '').split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

/**
 * Style of a relationship body (logical or deployment): the first
 * `style { ... }` block.  Undefined when no field is set.
 *
 * @param props - The relationship body's properties (`body.props`)
 */
export function readRelationshipStyle(props: readonly unknown[] | undefined): RelationshipStyle | undefined {
  const block = (props ?? []).find((p) => (p as StylePropNode).$type === 'RelationStyleProperty') as
    | StylePropNode
    | undefined;
  return nonEmpty(relationshipStyleOf(block?.props));
}

/**
 * Style of a relationship kind: the style properties written directly in the
 * kind declaration.  Undefined when no field is set.
 *
 * @param props - The kind declaration's properties (`props`)
 */
export function readKindRelationshipStyle(props: readonly unknown[] | undefined): RelationshipStyle | undefined {
  return nonEmpty(relationshipStyleOf(props));
}

/**
 * Merge two styles field by field: every field set in `own` overrides the
 * same field of `base`.  Undefined when neither sets a field.
 */
export function mergeStyle<T extends ElementStyle | RelationshipStyle>(
  base: T | undefined,
  own: T | undefined,
): T | undefined {
  return nonEmpty({ ...base, ...own } as T);
}

/**
 * LikeC4's `applyBidirectional`: the effective style of a bidirectional
 * relationship has a tail — the one written, else the head, else
 * `'normal'`.  A one-way relationship's style is returned unchanged.
 */
export function withBidirectionalTail(style: RelationshipStyle | undefined, bidirectional: boolean): RelationshipStyle | undefined {
  return bidirectional ? { ...style, tail: style?.tail ?? style?.head ?? 'normal' } : style;
}

/** Normalize the project's inherited styles with the installed LikeC4 defaults. */
export function projectStyleDefaults(config: EffectiveProjectConfig): LikeC4StyleDefaults {
  return LikeC4Styles.from(config.styles).defaults;
}

/** Apply the presentation layer used for model elements and deployment nodes. */
export function presentElementStyle(defaults: LikeC4StyleDefaults, style?: ElementStyle): ElementStyle {
  return {
    shape: defaults.shape,
    color: defaults.color,
    size: defaults.size,
    ...(defaults.border !== undefined && { border: defaults.border }),
    ...(defaults.opacity !== undefined && { opacity: `${defaults.opacity}%` }),
    ...(defaults.padding !== undefined && { padding: defaults.padding }),
    ...(defaults.text !== undefined && { textSize: defaults.text }),
    ...(defaults.iconPosition !== undefined && { iconPosition: defaults.iconPosition }),
    ...style,
  };
}

/** Apply getter defaults after the relationship has acquired its stored arrow tail. */
export function presentRelationshipStyle(defaults: LikeC4StyleDefaults, stored?: RelationshipStyle): RelationshipStyle {
  const { color, line, arrow } = defaults.relationship;
  return { color, line, head: arrow, ...stored };
}

function readElementStyleBlock(props: readonly unknown[] | undefined): ElementStyle {
  return elementStyleOf(elementStyleBlockProps(props));
}

function elementStyleBlockProps(props: readonly unknown[] | undefined): readonly unknown[] | undefined {
  const block = (props ?? []).find((p) => (p as StylePropNode).$type === 'ElementStyleProperty') as
    | StylePropNode
    | undefined;
  return block?.props;
}

/**
 * Element style fields written directly in a property list, as in a view
 * predicate's `with { ... }` block: later properties override earlier ones.
 * Undefined when no field is set.
 *
 * @param props - The properties (`custom.props`); non-style properties are skipped
 */
export function readElementStyleProps(props: readonly unknown[] | undefined): ElementStyle | undefined {
  return nonEmpty(elementStyleOf(props));
}

function elementStyleOf(props: readonly unknown[] | undefined): ElementStyle {
  const style: ElementStyle = {};
  for (const raw of props ?? []) {
    const prop = raw as StylePropNode;
    const value = typeof prop.value === 'string' && prop.value !== '' ? prop.value : undefined;
    switch (prop.$type) {
      case 'BorderProperty':
        if (value) style.border = value;
        break;
      case 'ColorProperty': {
        const color = readColor(prop);
        if (color) style.color = color;
        break;
      }
      case 'ShapeProperty':
        if (value) style.shape = value;
        break;
      case 'IconProperty': {
        const icon = readIcon(prop);
        if (icon) style.icon = icon;
        break;
      }
      case 'IconColorProperty': {
        const color = readColor(prop);
        if (color) style.iconColor = color;
        break;
      }
      case 'IconPositionProperty':
        if (value) style.iconPosition = value;
        break;
      case 'OpacityProperty':
        if (value) style.opacity = value;
        break;
      case 'MultipleProperty':
        style.multiple = prop.value === true;
        break;
      case 'SizingProperty':
        if (value === 'auto' || value === 'fixed') style.sizing = value;
        break;
      default: {
        const field = prop.$type === undefined ? undefined : ELEMENT_SIZE_FIELDS[prop.$type];
        if (field && value) style[field] = SIZE_TOKENS[value] ?? value;
      }
    }
  }
  return style;
}

function relationshipStyleOf(props: readonly unknown[] | undefined): RelationshipStyle {
  const style: RelationshipStyle = {};
  for (const raw of props ?? []) {
    const prop = raw as StylePropNode;
    const value = typeof prop.value === 'string' && prop.value !== '' ? prop.value : undefined;
    switch (prop.$type) {
      case 'ColorProperty': {
        const color = readColor(prop);
        if (color) style.color = color;
        break;
      }
      case 'LineProperty':
        if (value) style.line = value;
        break;
      case 'ArrowProperty':
        if (value && (prop.key === 'head' || prop.key === 'tail')) style[prop.key] = value;
        break;
    }
  }
  return style;
}

/** LikeC4 `toColor`: a theme color name or a custom color reference. */
function readColor(prop: StylePropNode): string | undefined {
  return prop.themeColor || prop.customColor?.$refText || undefined;
}

/** A library icon name (`tech:go`), or the value as written (`none`, a URL, a path). */
function readIcon(prop: StylePropNode): string | undefined {
  if (prop.libicon) return prop.libicon.$refText || undefined;
  return typeof prop.value === 'string' && prop.value !== '' ? prop.value : undefined;
}

function nonEmpty<T extends object>(style: T): T | undefined {
  return Object.values(style).some((v) => v !== undefined) ? style : undefined;
}
