/**
 * The read of the `global { }` blocks (US-5, D182): every predicate group,
 * dynamic predicate group, global style and style group of a `GlobalsIndex`,
 * with its rules read by the rule builder of the view reads; references
 * resolved in the global scope (an element, then a deployment node, then an
 * instance, D184).
 */
import type { GlobalDefinition, GlobalsIndex } from './globals-index.js';
import { toSourceRange } from './source-range.js';
import type { GlobalDefinitionInfo, GlobalsInfo, GlobalStyleInfo, ViewGlobalReference } from './types.js';
import { buildRuleInfo, globalScopeReader } from './view-query.js';
import type { ViewReferenceResolver } from './view-resolver.js';

/** Global groups hold no reference to a global definition; a rule builder still needs a resolver for one. */
const NO_GLOBAL_REFERENCE = (_kind: 'globalPredicate' | 'globalStyle', name: string): ViewGlobalReference => ({ text: name, target: null });

/** The globals of `globals` (see {@link GlobalsInfo}). */
export function buildGlobalsInfo(globals: GlobalsIndex, resolver: ViewReferenceResolver): GlobalsInfo {
  const reader = globalScopeReader(resolver);
  const base = (definition: GlobalDefinition): GlobalDefinitionInfo => ({
    name: definition.name,
    file: definition.file ?? '',
    sourceRange: toSourceRange(definition.node.$cstNode),
    declarationCount: definition.declarationCount,
  });
  const rules = (definition: GlobalDefinition) => definition.rules.map((rule) => buildRuleInfo(rule, reader, NO_GLOBAL_REFERENCE));
  const info: GlobalsInfo = { predicateGroups: [], dynamicPredicateGroups: [], styles: [], styleGroups: [] };
  for (const definition of globals.definitions()) {
    switch (definition.type) {
      case 'predicateGroup':
        info.predicateGroups.push({ ...base(definition), predicates: rules(definition) });
        break;
      case 'dynamicPredicateGroup':
        info.dynamicPredicateGroups.push({ ...base(definition), predicates: rules(definition) });
        break;
      case 'styleGroup':
        info.styleGroups.push({ ...base(definition), styles: rules(definition) });
        break;
      case 'style': {
        // A global style is a style rule with a name: read as one.
        const rule = buildRuleInfo({ index: 0, path: [0], kind: 'style', node: definition.node, items: [], members: [] }, reader, NO_GLOBAL_REFERENCE);
        const style: GlobalStyleInfo = { ...base(definition), targets: rule.targets ?? [], style: rule.style ?? {} };
        if (rule.notation !== undefined) style.notation = rule.notation;
        info.styles.push(style);
        break;
      }
    }
  }
  return info;
}
