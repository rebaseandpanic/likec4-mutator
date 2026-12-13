/**
 * Writes of global definitions (lc4m-15.32.1 US-9, D182): the checks
 * of a new definition — its name one `Id` token free in its namespace, at
 * least one rule or target (LikeC4 drops an empty definition silently),
 * its rules checked in the global scope (a reference resolves as LikeC4
 * scopes `global { }`: an element, then a deployment node, then an instance) against the kinds its group type takes — and its
 * text.
 */
import type { GlobalType } from '../query/types.js';
import { GLOBAL_NAMESPACE, isNonEmptyGlobal, type GlobalDefinition, type GlobalsIndex } from '../query/globals-index.js';
import type { ViewAstNode, ViewRuleEntry } from '../query/view-index.js';
import type { ViewReferenceResolver } from '../query/view-resolver.js';
import type { WorkspaceIndex } from '../query/workspace-index.js';
import { isLikeC4Id } from '../parser/grammar.js';
import { generateRule, type ElementStyle } from './codegen.js';
import type { GlobalTargetListAddress, StylePatch, StyleRuleSpec } from './rule-specs.js';
import { ruleTargetList, type RuleTargetList } from './view-address.js';
import { checkRuleSpec, InvalidWriteError, type ViewRuleText } from './write-checks.js';
import type { ParsedDocument } from '../parser/types.js';
import { BodyInsertions } from './body-layout.js';
import type { CstNodeLike } from './cst-helpers.js';
import { getNodeIndent } from './indent.js';
import type { TextEdit } from './text-edit.js';
import type { TextInput } from './text-values.js';
import { GrammarUtils, type CstNode as LangiumCstNode } from 'langium';

const quote = (value: unknown): string => JSON.stringify(value);

/** A global style's targets, style fields and notation. */
export interface GlobalStyleSpec {
  targets: string;
  style?: ElementStyle;
  notation?: TextInput;
}

/** A patch of a global style (D187): `targets` REPLACE, `style` fields MERGE (`null` removes one), `notation` REPLACE (`null` removes it). */
export interface GlobalStylePatch {
  targets?: string;
  style?: StylePatch;
  notation?: TextInput | null;
}

/** A new global definition: the rules of a group, or the fields of a global style. */
export type GlobalDefinitionSpec =
  | { type: 'predicateGroup' | 'dynamicPredicateGroup'; name: string; predicates: ViewRuleText[] }
  | ({ type: 'style'; name: string } & GlobalStyleSpec)
  | { type: 'styleGroup'; name: string; styles: StyleRuleSpec[] };

/** What a definition type is called in messages. */
export const GLOBAL_TYPE_NAMES: Readonly<Record<GlobalType, string>> = {
  predicateGroup: 'predicate group',
  dynamicPredicateGroup: 'dynamic predicate group',
  style: 'global style',
  styleGroup: 'style group',
};

/**
 * The name of a new definition of `type`: one `Id` token, not used by
 * a definition of its namespace in any loaded file — predicate groups of
 * both kinds share one, global styles and style groups another (LikeC4:
 * `Duplicate …`).
 *
 * @throws {InvalidWriteError} on `field`
 */
export function checkGlobalName(type: GlobalType, name: unknown, globals: GlobalsIndex, field = 'name'): asserts name is string {
  if (typeof name !== 'string' || !isLikeC4Id(name)) {
    throw new InvalidWriteError(field, `${quote(name)} is not a name of a ${GLOBAL_TYPE_NAMES[type]}: expected one identifier`);
  }
  const [taken] = globals.definitionsOf(GLOBAL_NAMESPACE[type], name);
  if (taken) {
    throw new InvalidWriteError(
      field,
      `a ${GLOBAL_TYPE_NAMES[taken.type]} '${name}' is already defined (in '${taken.file}'); ${
        GLOBAL_NAMESPACE[type] === 'predicate' ? 'predicate groups and dynamic predicate groups' : 'global styles and style groups'
      } share one namespace (LikeC4 reports Duplicate …)`,
    );
  }
}

/**
 * The checks of a new definition `spec` written in the global scope from
 * `scope` (the `global` block it goes into, or the document root): its name
 * ({@link checkGlobalName}); not empty (INV-10) — a group has a rule, a global
 * style a target (LikeC4 drops an empty definition silently); each rule of
 * a group checked as a rule of that group type (`include` / `exclude` in a
 * predicate group, `include` in a dynamic one, `style` in a style group),
 * a global style's fields as a view `style` rule — on `predicates[i].*`,
 * `styles[i].*`, or `targets`, `style.<field>`, `notation`.
 *
 * @throws {InvalidWriteError} naming the offending field
 */
export function checkGlobalDefinition(
  spec: GlobalDefinitionSpec,
  scope: ViewAstNode,
  globals: GlobalsIndex,
  resolver: ViewReferenceResolver,
  workspace: WorkspaceIndex,
): void {
  checkGlobalName(spec.type, spec.name, globals);
  switch (spec.type) {
    case 'predicateGroup':
    case 'dynamicPredicateGroup':
      checkRuleList(spec.type, 'predicates', spec.predicates, scope, resolver, workspace);
      return;
    case 'styleGroup':
      checkRuleList(spec.type, 'styles', spec.styles, scope, resolver, workspace);
      return;
    case 'style': {
      if (typeof spec.targets === 'string' && spec.targets.trim() === '') {
        throw new InvalidWriteError('targets', `${quote(spec.targets)}: a global style needs a target (LikeC4 drops one without, and ignores the references to it)`);
      }
      const { targets, style, notation } = spec;
      checkRuleSpec(
        { kind: 'style', targets, ...(style !== undefined && { style }), ...(notation !== undefined && { notation }) },
        { scope: 'global', container: 'styleGroup', node: scope },
        resolver,
        workspace,
        '',
      );
    }
  }
}

/** The rules of a new group: a non-empty list (INV-10), each checked as a rule of the group type. */
function checkRuleList(
  type: 'predicateGroup' | 'dynamicPredicateGroup' | 'styleGroup',
  field: 'predicates' | 'styles',
  rules: unknown,
  scope: ViewAstNode,
  resolver: ViewReferenceResolver,
  workspace: WorkspaceIndex,
): void {
  if (!Array.isArray(rules)) throw new InvalidWriteError(field, `${quote(rules)} is not a list of rules`);
  if (!isNonEmptyGlobal(type, { rules: rules.length, targets: 0 })) {
    throw new InvalidWriteError(field, `a ${GLOBAL_TYPE_NAMES[type]} needs a rule: LikeC4 drops an empty one silently and ignores the references to it`);
  }
  rules.forEach((rule, i) => checkRuleSpec(rule, { scope: 'global', container: type, node: scope }, resolver, workspace, `${field}[${i}]`));
}

/**
 * The text of the definition `spec`: `predicateGroup <name> {`,
 * `dynamicPredicateGroup <name> {` or `styleGroup <name> {` with one rule
 * per line one level deeper, or `style <name> <targets> {` with one style
 * field per line, then its notation.
 *
 * @param indent - Indentation of the definition's first line
 */
export function generateGlobalDefinition(indent: string, spec: GlobalDefinitionSpec): string {
  const inner = `${indent}  `;
  switch (spec.type) {
    case 'predicateGroup':
    case 'dynamicPredicateGroup':
      return [`${indent}${spec.type} ${spec.name} {`, ...spec.predicates.map((rule) => generateRule(inner, rule)), `${indent}}`].join('\n');
    case 'styleGroup':
      return [`${indent}styleGroup ${spec.name} {`, ...spec.styles.map((rule) => generateRule(inner, rule)), `${indent}}`].join('\n');
    case 'style': {
      const { targets, style, notation } = spec;
      // A global style is written as a view `style` rule with its name after the keyword.
      const rule = generateRule(indent, { kind: 'style', targets, ...(style !== undefined && { style }), ...(notation !== undefined && { notation }) });
      return `${indent}style ${spec.name} ${rule.slice(`${indent}style `.length)}`;
    }
  }
}

/** Address of a rule inside a global group: its 0-based position among the group's rules; `text`, when given, must equal its source text. */
export interface GlobalRuleAddress {
  index: number;
  text?: string;
}

/**
 * The one definition of `type` named `name` (INV-3): `type` one of the
 * four definition types, `name` defined exactly once in its namespace —
 * a name defined twice (LikeC4 `Duplicate …`) is ambiguous.
 *
 * @throws {InvalidWriteError} on `type` or `name`
 */
export function globalDefinitionAt(globals: GlobalsIndex, type: unknown, name: unknown): GlobalDefinition {
  if (typeof type !== 'string' || !Object.hasOwn(GLOBAL_NAMESPACE, type)) {
    throw new InvalidWriteError('type', `${quote(type)} is not a global definition type: expected one of ${Object.keys(GLOBAL_NAMESPACE).join(', ')}`);
  }
  const t = type as GlobalType;
  const all = typeof name === 'string' ? globals.definitionsOf(GLOBAL_NAMESPACE[t], name) : [];
  const found = all.filter((d) => d.type === t);
  if (found.length === 0) throw new InvalidWriteError('name', `no ${GLOBAL_TYPE_NAMES[t]} ${quote(name)} is defined in a loaded file`);
  if (all.length > 1) {
    throw new InvalidWriteError(
      'name',
      `${quote(name)} is defined ${all.length} times (${all.map((d) => `a ${GLOBAL_TYPE_NAMES[d.type]} in '${d.file}'`).join(', ')}; LikeC4 reports Duplicate …): the address is ambiguous`,
    );
  }
  return found[0]!;
}

/** The group definition `definition` for a rule write: a global style has no rules. */
export function globalGroup(definition: GlobalDefinition): GlobalDefinition & { type: 'predicateGroup' | 'dynamicPredicateGroup' | 'styleGroup' } {
  if (definition.type === 'style') {
    throw new InvalidWriteError('type', `'${definition.name}' is a global style, which has no rules: write it with updateGlobalStyle`);
  }
  return definition as GlobalDefinition & { type: 'predicateGroup' | 'dynamicPredicateGroup' | 'styleGroup' };
}

/**
 * The rule at `address` of the group `group`.
 *
 * @throws {InvalidWriteError} on `<field>`, `<field>.index` or `<field>.text`
 */
export function globalRuleAt(group: GlobalDefinition, address: GlobalRuleAddress, field: string): ViewRuleEntry {
  if (typeof address !== 'object' || address === null) {
    throw new InvalidWriteError(field, `expected a rule address { index, text? }, got ${quote(address)}`);
  }
  const { index, text } = address;
  const where = `the ${GLOBAL_TYPE_NAMES[group.type]} '${group.name}'`;
  if (!Number.isInteger(index) || index < 0 || index >= group.rules.length) {
    throw new InvalidWriteError(`${field}.index`, `${quote(index)} is not the index of a rule of ${where}, which has ${group.rules.length}`);
  }
  const rule = group.rules[index]!;
  if (text !== undefined) {
    const actual = rule.node.$cstNode?.text ?? '';
    if (text !== actual) throw new InvalidWriteError(`${field}.text`, `${quote(text)} does not match rule ${index} of ${where}, which reads ${quote(actual)}`);
  }
  return rule;
}

/**
 * The rule at `address` of the predicate group or dynamic predicate group
 * `group` ({@link globalRuleAt}), for an item write.  `address` may be a
 * composite address: only its `index` and `text` are read.
 *
 * @throws {InvalidWriteError} on `<field>.index` or `<field>.text`
 */
export function globalPredicateRuleAt(group: GlobalDefinition, address: GlobalRuleAddress, field: string): ViewRuleEntry {
  if (group.type !== 'predicateGroup' && group.type !== 'dynamicPredicateGroup') {
    throw new Error(`internal: the ${GLOBAL_TYPE_NAMES[group.type]} '${group.name}' has no predicates`);
  }
  return globalRuleAt(group, { index: address.index, ...(address.text !== undefined && { text: address.text }) }, field);
}

/**
 * The target list `at` of the global style or style group `definition`: the
 * global style's own targets for `{}`, or the targets of the style at
 * `at.index` (with the `text` guard) of a style group.  `at` may be a
 * composite address: only its `index` and `text` are read.  Its shape is
 * checked before the definition is selected (`globalTargetListShape`).
 *
 * @throws {InvalidWriteError} on `<field>.index` or `<field>.text` (a style group)
 */
export function globalTargetListAt(definition: GlobalDefinition, at: GlobalTargetListAddress, field: string): RuleTargetList {
  switch (definition.type) {
    case 'style':
      return { node: definition.node, targets: definition.targets, name: `the global style '${definition.name}'` };
    case 'styleGroup': {
      const style = globalRuleAt(definition, { index: at.index as number, ...(at.text !== undefined && { text: at.text }) }, field);
      return ruleTargetList(style, `style ${style.index} of the style group '${definition.name}'`);
    }
    default:
      throw new Error(`internal: the ${GLOBAL_TYPE_NAMES[definition.type]} '${definition.name}' has no targets`);
  }
}

/**
 * The edits that write a rule into the group `group`: before its rule
 * starting at `before` when given, else at the end of the group.
 *
 * @param rule - The rule's lines for an indentation, without the final line break
 */
export function addGlobalRuleEdits(doc: ParsedDocument, group: GlobalDefinition, rule: (indent: string) => string, before?: number): TextEdit[] {
  const { fullText } = doc;
  const cst = group.node.$cstNode as CstNodeLike | undefined;
  if (!cst) throw new Error(`internal: the ${GLOBAL_TYPE_NAMES[group.type]} '${group.name}' has no CST node`);
  const inserts = BodyInsertions.forBlock(cst, fullText, getNodeIndent(group.node, fullText));
  const line = `${rule(inserts.innerIndent)}\n`;
  if (before === undefined) inserts.append(line);
  else inserts.before(before, line);
  return inserts.apply([]);
}

/** The written name of the definition `definition`: the `name` of a group, the `id` of a global style or style group. */
export function globalNameNode(definition: GlobalDefinition): { offset: number; end: number } {
  const node = definition.node;
  const cst =
    definition.type === 'style' || definition.type === 'styleGroup'
      ? ((node.id as ViewAstNode | undefined)?.$cstNode as { offset: number; end: number } | undefined)
      : (GrammarUtils.findNodeForProperty(node.$cstNode as unknown as LangiumCstNode, 'name') ?? undefined);
  if (!cst) throw new Error(`internal: the ${GLOBAL_TYPE_NAMES[definition.type]} '${definition.name}' has no written name`);
  return { offset: cst.offset, end: cst.end };
}
