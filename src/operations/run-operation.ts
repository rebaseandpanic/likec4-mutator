/**
 * One `apply` operation run on a mutator: the library call the operation
 * stands for, and the lines `apply` prints for it.  Shared by `apply` and
 * the single-operation commands, so both pass the same calls and print the
 * same lines.
 */
import type { CascadedColorReference, CascadedReference, LikeC4Mutator } from '../mutator/mutator.js';
import { deploymentRelationshipSelector, type Mutation } from '../mutations-file.js';
import type { ImplicitFlowRemoval, MetadataOccurrenceResult, ViewAddress } from '../query/types.js';
import { rangeText, subjectText } from './metadata-subject-text.js';
import { selectorText } from '../mutator/view-address.js';
import { matchesSourceAddress } from '../workspace/source-address.js';

/** What {@link runOperation} did. */
export interface OperationOutcome {
  /** The library method's return value; `null` when it returns nothing */
  result: unknown;
  /** The lines `apply` prints for the operation, without line ends; often none */
  lines: string[];
  /** The last of `lines` that list the constructs a cascade removed; none without a cascade */
  cascadeLines: string[];
  /**
   * The last of `lines` that report the address of an unnamed view the
   * operation created (lc4m-59 US-2): one `address: <file> #<occurrence>`
   * line, else none
   */
  addressLines: string[];
}

/** The line reporting the address of an unnamed view a write created or moved. */
function addressLine(address: ViewAddress): string {
  return `address: ${address.file} #${address.occurrence}`;
}

/**
 * The lines of an occurrence write's report (lc4m-15.79 US-9): the changed
 * files and the edited block, then one line per subject with its
 * declaration, `present` or `absent`, `changed` or `unchanged`, and its
 * effective metadata before and after.
 */
function occurrenceLines(op: Mutation['op'], result: MetadataOccurrenceResult): string[] {
  return [
    `  ${op}: ${result.changedFiles.length > 0 ? `changed ${result.changedFiles.join(', ')}` : 'no file changed'}` +
      `; block ${result.block} ${result.blockRead ? 'read' : 'not read'}`,
    ...result.subjects.map(subject => [
      `    subject ${subjectText(subject)}`,
      rangeText(subject.file, subject.sourceRange),
      subject.present ? 'present' : 'absent',
      subject.changed ? 'changed' : 'unchanged',
      `before ${JSON.stringify(subject.before)}`,
      `after ${JSON.stringify(subject.after)}`,
    ].join('  ')),
  ];
}

function assertNever(x: never): never {
  throw new Error(`Unhandled mutation op: ${(x as { op: string }).op}`);
}

/** A result line naming what a removal removed, with the count of relationships it took along. */
function removedLine(op: Mutation['op'], what: string, relationships: number): string {
  return `  ${op}: removed ${what}${relationships > 0 ? ` (${relationships} relationship(s) also removed)` : ''}`;
}

/** A result line listing the references a cascade removed, `file:line:column (role)` at their pre-write positions. */
function cascadedLines(op: Mutation['op'], cascaded: CascadedReference[] | CascadedColorReference[] | undefined): string[] {
  if (!cascaded || cascaded.length === 0) return [];
  const list = cascaded.map((ref) => `${ref.file}:${ref.line}:${ref.column} (${ref.role})`).join(', ');
  return [`  ${op}: cascade removed ${list}`];
}

/** A result line naming the `par` blocks a step move or removal emptied (pre-write paths). */
function removedBlocksLines(op: Mutation['op'], paths: number[][]): string[] {
  if (paths.length === 0) return [];
  return [`  ${op}: removed the emptied par block(s) ${paths.map((p) => JSON.stringify(p)).join(', ')}`];
}

function implicitFlowRemovalLines(
  op: Mutation['op'], removals: ImplicitFlowRemoval[] | undefined, legacyParallel: number[][] = [],
): string[] {
  const events = (removals ?? []).filter(({ kind }) =>
    legacyParallel.length === 0 || (kind !== 'par' && kind !== 'parallel'));
  return [
    ...removedBlocksLines(op, legacyParallel),
    ...events.map(({ kind, view, path }) => `  ${op}: removed the emptied ${kind} at ${JSON.stringify(path)} in view '${view}'`),
  ];
}

/**
 * Run `mutation` on `mutator` with the library call `apply` makes for it.
 * The mutation is expected to have passed `validateMutation`.  Errors of the
 * library call (an `InvalidWriteError` among them) propagate unchanged.
 */
export function runOperation(mutator: LikeC4Mutator, mutation: Mutation): OperationOutcome {
  const done = (result: unknown, lines: string[] = [], cascadeLines: string[] = [], addressLines: string[] = []): OperationOutcome => ({
    result: result === undefined ? null : result,
    lines: [...lines, ...cascadeLines, ...addressLines],
    cascadeLines,
    addressLines,
  });
  switch (mutation.op) {
    case 'addBlock': {
      const result = mutator.addBlock(mutation.type, mutation.file, mutation);
      return done(result, [`  addBlock: added a ${mutation.type} block ${JSON.stringify(result.block)}`]);
    }
    case 'removeBlock': {
      const { type, block } = mutation;
      return done(mutator.removeBlock(type, block), [`  removeBlock: removed the ${type} block ${block.file}#${block.index}`]);
    }
    case 'addImport':
      return done(mutator.addImport(mutation), [`  addImport: imported '${mutation.name}' from '${mutation.project}'`]);
    case 'updateImport': {
      const result = mutator.updateImport(mutation, mutation.patch);
      return done(result, result.changedFiles.map(file => `  updateImport: updated an import in '${file}'`));
    }
    case 'removeImport': {
      const result = mutator.removeImport(mutation);
      return done(result, [`  removeImport: removed an import from '${result.changedFiles[0]}'`]);
    }
    case 'addLibraryIcon':
      return done(mutator.addLibraryIcon(mutation), [`  addLibraryIcon: declared '${mutation.name}'`]);
    case 'removeLibraryIcon': {
      const result = mutator.removeLibraryIcon(mutation);
      return done(result, [`  removeLibraryIcon: removed an icon from '${result.changedFiles[0]}'`]);
    }
    case 'renameLibraryIcon': {
      const { address, newName } = mutation;
      const oldName = address === undefined ? mutation.name : mutator.listLibraryIcons({ kind: 'custom' })
        .find(icon => icon.kind === 'custom' && matchesSourceAddress(address, icon.address))?.name;
      const result = mutator.renameLibraryIcon(mutation, newName);
      return done(result, [`  renameLibraryIcon: renamed '${oldName}' to '${newName}'`]);
    }
    case 'addElement': {
      const m = mutation;
      const createdFqn = mutator.addElement(m.parent ?? null, {
        block: m.block,
        name: m.id,
        kind: m.kind,
        declarationForm: m.declarationForm,
        textPlacement: m.textPlacement,
        title: m.title,
        file: m.file,
        extend: m.extend,
        summary: m.summary,
        description: m.description,
        technology: m.technology,
        tags: m.tags,
        links: m.links,
        style: m.style,
        bodyIcon: m.bodyIcon,
        metadata: m.metadata,
      });
      return done(createdFqn, [`  addElement: created '${createdFqn}'`]);
    }
    case 'addRelationship': {
      const m = mutation;
      return done(
        mutator.addRelationship(m.source, m.target, m.label, {
          block: m.block,
          extend: m.extend,
          textPlacement: m.textPlacement,
          tagsPlacement: m.tagsPlacement,
          description: m.description,
          technology: m.technology,
          tags: m.tags,
          links: m.links,
          metadata: m.metadata,
          style: m.style,
          ...(m.kind !== undefined && { kind: m.kind }),
          ...(m.kindForm !== undefined && { kindForm: m.kindForm }),
          ...(m.bidirectional !== undefined && { bidirectional: m.bidirectional }),
          ...(m.placement !== undefined && { placement: m.placement }),
          ...(m.file !== undefined && { file: m.file }),
          ...(m.shared !== undefined && { shared: m.shared }),
        }),
      );
    }
    case 'addView': {
      const m = mutation;
      const fields = {
        target: m.target,
        title: m.title,
        includes: m.includes,
        ...(m.autoLayout !== undefined && { autoLayout: m.autoLayout }),
        ...(m.description !== undefined && { description: m.description }),
        ...(m.extends !== undefined && { extends: m.extends }),
        ...(m.tags !== undefined && { tags: m.tags }),
        ...(m.links !== undefined && { links: m.links }),
        ...(m.variant !== undefined && { variant: m.variant }),
        ...(m.file !== undefined && { file: m.file }),
        ...(m.folder !== undefined && { folder: m.folder }),
        ...(m.block !== undefined && { block: m.block }),
      };
      const steps = m.steps === undefined ? {} : { steps: m.steps };
      if (m.id !== null) return done(mutator.addView({ id: m.id, type: m.type, ...fields, ...steps }));
      // `validateMutation` refuses `null` with another type, and the library
      // refuses it again on `id`, so the type is passed as given.
      const created = mutator.addView({ id: null, type: m.type as 'element', ...fields, ...steps });
      return done(created, [], [], [addressLine(created.address)]);
    }
    case 'updateView': {
      const { op: _op, id, ...patch } = mutation;
      return done(mutator.updateView(id, patch));
    }
    case 'addViewRule': {
      const m = mutation;
      return done(
        mutator.addViewRule(m.id, m.rule, {
          ...(m.before !== undefined && { before: m.before }),
          ...(m.into !== undefined && { into: m.into }),
        }),
      );
    }
    case 'replaceViewRule': {
      const m = mutation;
      return done(mutator.replaceViewRule(m.id, m.address, m.rule));
    }
    case 'updateViewRule': {
      const m = mutation;
      return done(mutator.updateViewRule(m.id, m.address, m.patch));
    }
    case 'moveViewRule': {
      const m = mutation;
      return done(mutator.moveViewRule(m.id, m.from, m.to));
    }
    case 'removeViewRule': {
      const m = mutation;
      return done(mutator.removeViewRule(m.id, m.address));
    }
    case 'addViewRuleItem': {
      const m = mutation;
      return done(mutator.addViewRuleItem(m.id, m.rule, m.item, { ...(m.before !== undefined && { before: m.before }) }));
    }
    case 'updateViewRuleItem': {
      const m = mutation;
      return done(mutator.updateViewRuleItem(m.id, m.address, m.patch));
    }
    case 'removeViewRuleItem': {
      const m = mutation;
      return done(mutator.removeViewRuleItem(m.id, m.address));
    }
    case 'addViewRuleTarget': {
      const m = mutation;
      return done(mutator.addViewRuleTarget(m.id, m.rule, m.target, { ...(m.before !== undefined && { before: m.before }) }));
    }
    case 'updateViewRuleTarget': {
      const m = mutation;
      return done(mutator.updateViewRuleTarget(m.id, m.address, m.target));
    }
    case 'removeViewRuleTarget': {
      const m = mutation;
      return done(mutator.removeViewRuleTarget(m.id, m.address));
    }
    case 'addViewsBlockStyleTarget': {
      const m = mutation;
      return done(mutator.addViewsBlockStyleTarget(m.block, m.style, m.target, { ...(m.before !== undefined && { before: m.before }) }));
    }
    case 'updateViewsBlockStyleTarget': {
      const m = mutation;
      return done(mutator.updateViewsBlockStyleTarget(m.block, m.address, m.target));
    }
    case 'removeViewsBlockStyleTarget': {
      const m = mutation;
      return done(mutator.removeViewsBlockStyleTarget(m.block, m.address));
    }
    case 'updateViewsBlock': {
      const m = mutation;
      return done(mutator.updateViewsBlock(m.block, { ...(m.folder !== undefined && { folder: m.folder }) }));
    }
    case 'addViewsBlockStyle': {
      const m = mutation;
      return done(mutator.addViewsBlockStyle(m.block, m.rule, { ...(m.before !== undefined && { before: m.before }) }));
    }
    case 'updateViewsBlockStyle': {
      const m = mutation;
      return done(mutator.updateViewsBlockStyle(m.block, m.address, m.patch));
    }
    case 'removeViewsBlockStyle': {
      const m = mutation;
      return done(mutator.removeViewsBlockStyle(m.block, m.address));
    }
    case 'addGlobalPredicateGroup': {
      const m = mutation;
      return done(mutator.addGlobalPredicateGroup(m.name, m.predicates, { file: m.file, block: m.block }));
    }
    case 'addGlobalDynamicPredicateGroup': {
      const m = mutation;
      return done(mutator.addGlobalDynamicPredicateGroup(m.name, m.predicates, { file: m.file, block: m.block }));
    }
    case 'addGlobalStyle': {
      const m = mutation;
      return done(
        mutator.addGlobalStyle(
          m.name,
          { targets: m.targets, ...(m.style !== undefined && { style: m.style }), ...(m.notation !== undefined && { notation: m.notation }) },
          { file: m.file, block: m.block },
        ),
      );
    }
    case 'addGlobalStyleGroup': {
      const m = mutation;
      return done(mutator.addGlobalStyleGroup(m.name, m.styles, { file: m.file, block: m.block }));
    }
    case 'updateGlobalStyle': {
      const m = mutation;
      return done(mutator.updateGlobalStyle(m.name, m.patch));
    }
    case 'addGlobalRule': {
      const m = mutation;
      return done(mutator.addGlobalRule(m.type, m.name, m.rule, { ...(m.before !== undefined && { before: m.before }) }));
    }
    case 'updateGlobalRule': {
      const m = mutation;
      return done(mutator.updateGlobalRule(m.type, m.name, m.address, m.rule));
    }
    case 'removeGlobal': {
      const m = mutation;
      const result = mutator.removeGlobal(m.type, m.name, { cascade: m.cascade === true });
      return done(result, [`  removeGlobal: removed the ${m.type} '${m.name}'`], cascadedLines(m.op, result.cascaded));
    }
    case 'renameGlobal': {
      const m = mutation;
      return done(mutator.renameGlobal(m.type, m.name, m.newName));
    }
    case 'removeGlobalRule': {
      const m = mutation;
      return done(mutator.removeGlobalRule(m.type, m.name, m.address));
    }
    case 'addGlobalRuleItem': {
      const m = mutation;
      return done(mutator.addGlobalRuleItem(m.type, m.name, m.rule, m.item, { ...(m.before !== undefined && { before: m.before }) }));
    }
    case 'updateGlobalRuleItem': {
      const m = mutation;
      return done(mutator.updateGlobalRuleItem(m.type, m.name, m.address, m.patch));
    }
    case 'removeGlobalRuleItem': {
      const m = mutation;
      return done(mutator.removeGlobalRuleItem(m.type, m.name, m.address));
    }
    case 'addGlobalTarget': {
      const m = mutation;
      return done(mutator.addGlobalTarget(m.type, m.name, m.at, m.target, { ...(m.before !== undefined && { before: m.before }) }));
    }
    case 'updateGlobalTarget': {
      const m = mutation;
      return done(mutator.updateGlobalTarget(m.type, m.name, m.address, m.target));
    }
    case 'removeGlobalTarget': {
      const m = mutation;
      return done(mutator.removeGlobalTarget(m.type, m.name, m.address));
    }
    case 'renameView': {
      const m = mutation;
      const result = mutator.renameView(m.id, m.newId);
      return done(result, result.changedFiles.length > 0 ? [`  renameView: renamed '${m.id}' to '${m.newId}'`] : []);
    }
    case 'moveView': {
      const m = mutation;
      const result = mutator.moveView(m.id, { file: m.file, block: m.block, folder: m.folder });
      return done(result, [], [], result.address ? [addressLine(result.address)] : []);
    }
    case 'removeView': {
      const m = mutation;
      const result = mutator.removeView(m.id, { cascade: m.cascade === true });
      return done(result, [`  removeView: removed ${selectorText(m.id)}`], cascadedLines(m.op, result.cascaded));
    }
    case 'addViewFlow':
      return done(mutator.addViewFlow(mutation.id, mutation.path, mutation.flow));
    case 'addViewFlowPart':
      return done(mutator.addViewFlowPart(mutation.id, mutation.path, mutation.part));
    case 'updateViewFlow':
      return done(mutator.updateViewFlow(mutation.id, mutation.address, mutation.patch));
    case 'updateViewFlowPart':
      return done(mutator.updateViewFlowPart(mutation.id, mutation.address, mutation.patch));
    case 'removeViewFlowPart': {
      const result = mutator.removeViewFlowPart(mutation.id, mutation.address);
      return done(result, implicitFlowRemovalLines(mutation.op, result.implicitFlowRemovals));
    }
    case 'moveViewFlowPart': {
      const result = mutator.moveViewFlowPart(mutation.id, mutation.from, mutation.to);
      return done(result, implicitFlowRemovalLines(mutation.op, result.implicitFlowRemovals));
    }
    case 'addViewStep': {
      const m = mutation;
      return done(mutator.addViewStep(m.id, m.step, m.path !== undefined ? { path: m.path } : {}));
    }
    case 'addViewChain':
      return done(mutator.addViewChain(mutation.id, mutation.chain, mutation.path === undefined ? {} : { path: mutation.path }));
    case 'addViewChainSegment':
      return done(mutator.addViewChainSegment(mutation.id, mutation.address, mutation.at, mutation.segment));
    case 'removeViewChainSegment':
      return done(mutator.removeViewChainSegment(mutation.id, mutation.address));
    case 'updateViewStep': {
      const m = mutation;
      return done(mutator.updateViewStep(m.id, m.address, m.patch));
    }
    case 'moveViewStep': {
      const m = mutation;
      const result = mutator.moveViewStep(m.id, m.from, m.to);
      return done(result, implicitFlowRemovalLines(m.op, result.implicitFlowRemovals, result.removedParallelBlocks));
    }
    case 'removeViewStep': {
      const m = mutation;
      const result = mutator.removeViewStep(m.id, m.address);
      return done(result, implicitFlowRemovalLines(m.op, result.implicitFlowRemovals, result.removedParallelBlocks));
    }
    case 'addViewParallel': {
      const m = mutation;
      return done(
        mutator.addViewParallel(m.id, {
          ...(m.path !== undefined && { path: m.path }),
          ...(m.statements !== undefined && { statements: m.statements }),
          ...(m.steps !== undefined && { steps: m.steps }),
        }),
      );
    }
    case 'updateElement': {
      const m = mutation;
      return done(
        mutator.updateElement(m.fqn, {
          kind: m.kind,
          declarationForm: m.declarationForm,
          textPlacement: m.textPlacement,
          title: m.title,
          summary: m.summary,
          description: m.description,
          technology: m.technology,
          tags: m.tags,
          links: m.links,
          style: m.style,
          bodyIcon: m.bodyIcon,
          metadata: m.metadata,
        }),
      );
    }
    case 'removeElement': {
      const m = mutation;
      const result = mutator.removeElement(m.fqn, { cascade: m.cascade === true });
      return done(
        result,
        [removedLine(m.op, `'${m.fqn}'`, result.removedRelationships.length)],
        [
          ...cascadedLines(m.op, result.cascaded),
          ...implicitFlowRemovalLines(m.op, result.implicitFlowRemovals),
        ],
      );
    }
    case 'addElementExtend': {
      const { op: _op, fqn, ...opts } = mutation;
      const result = mutator.addElementExtend(fqn, opts);
      return done(result, [
        `  addElementExtend: ${result.merged ? 'merged into the extend block' : 'added an extend block'} of '${fqn}' in '${opts.file ?? opts.block!.file}'`,
      ]);
    }
    case 'addRelationshipExtend': {
      const { op: _op, source, target, matchKind, matchTitle, matchBidirectional, position, ...opts } = mutation;
      const result = mutator.addRelationshipExtend(
        {
          source,
          target,
          ...(matchKind !== undefined && { matchKind }),
          ...(matchTitle !== undefined && { matchTitle }),
          ...(matchBidirectional !== undefined && { matchBidirectional }),
          ...(position !== undefined && { position }),
        },
        opts,
      );
      return done(result, [
        `  addRelationshipExtend: ${result.merged ? 'merged into the extend block' : 'added an extend block'} of '${source}' -> '${target}' in '${opts.file ?? opts.block!.file}'`,
      ]);
    }
    case 'addKind': {
      const { op: _op, type, name, ...opts } = mutation;
      return done(mutator.addKind(type, name, opts), [`  addKind: declared the ${type} kind '${name}'`]);
    }
    case 'updateElementExtend': {
      const { op, tags, links, metadata, ...selector } = mutation;
      const result = mutator.updateElementExtend(selector, { tags, links, metadata });
      return done(result, [`  ${op}: updated an extension of '${selector.fqn}' in '${selector.file}'`]);
    }
    case 'removeElementExtend': {
      const { op, ...selector } = mutation;
      const result = mutator.removeElementExtend(selector);
      return done(result, [`  ${op}: removed an extension of '${selector.fqn}' in '${selector.file}'`]);
    }
    case 'updateRelationshipExtend': {
      const { op, tags, links, metadata, ...selector } = mutation;
      const result = mutator.updateRelationshipExtend(selector, { tags, links, metadata });
      return done(result, [`  ${op}: updated a relationship extension in '${selector.file}'`]);
    }
    case 'removeRelationshipExtend': {
      const { op, ...selector } = mutation;
      const result = mutator.removeRelationshipExtend(selector);
      return done(result, [`  ${op}: removed a relationship extension in '${selector.file}'`]);
    }
    case 'updateKind': {
      const { op: _op, type, name, ...patch } = mutation;
      return done(mutator.updateKind(type, name, patch), [`  updateKind: changed the ${type} kind '${name}'`]);
    }
    case 'addTag': {
      const { op: _op, name, ...opts } = mutation;
      return done(mutator.addTag(name, opts), [`  addTag: declared the tag '${name}'`]);
    }
    case 'updateTag': {
      const { name, color } = mutation;
      return done(mutator.updateTag(name, { color }), [`  updateTag: changed the color of the tag '${name}'`]);
    }
    case 'addColor': {
      const { name, value, file, block } = mutation;
      return done(mutator.addColor(name, value, { file, block }), [`  addColor: declared the color '${name}'`]);
    }
    case 'updateColor': {
      const { name, value } = mutation;
      return done(mutator.updateColor(name, value), [`  updateColor: changed the color '${name}'`]);
    }
    case 'renameColor': {
      const { name, newName } = mutation;
      return done(mutator.renameColor(name, newName), [`  renameColor: renamed the color '${name}' to '${newName}'`]);
    }
    case 'removeColor': {
      const { name, replacement, cascade } = mutation;
      const result = mutator.removeColor(name, { replacement, cascade });
      return done(result, [`  removeColor: removed the color '${name}'`], cascadedLines(mutation.op, result.cascaded));
    }
    case 'renameKind': {
      const m = mutation;
      return done(mutator.renameKind(m.type, m.name, m.newName), [
        `  renameKind: renamed the ${m.type} kind '${m.name}' to '${m.newName}'`,
      ]);
    }
    case 'removeKind': {
      const m = mutation;
      return done(mutator.removeKind(m.type, m.name), [`  removeKind: removed the ${m.type} kind '${m.name}'`]);
    }
    case 'renameTag': {
      const m = mutation;
      return done(mutator.renameTag(m.name, m.newName), [`  renameTag: renamed the tag '${m.name}' to '${m.newName}'`]);
    }
    case 'removeTag': {
      const m = mutation;
      return done(mutator.removeTag(m.name), [`  removeTag: removed the tag '${m.name}'`]);
    }
    case 'renameElement': {
      const m = mutation;
      const result = mutator.renameElement(m.fqn, m.newName);
      return done(result, [`  renameElement: renamed '${m.fqn}' to '${result.fqn}'`]);
    }
    case 'moveElement': {
      const m = mutation;
      const result = mutator.moveElement(m.fqn, { block: m.block, parent: m.parent, file: m.file, extend: m.extend });
      return done(result, [`  moveElement: moved '${m.fqn}' to '${result.fqn}'`]);
    }
    case 'removeRelationship': {
      const m = mutation;
      return done(
        mutator.removeRelationship({
          source: m.source,
          target: m.target,
          matchKind: m.matchKind,
          matchTitle: m.matchTitle,
          matchBidirectional: m.matchBidirectional,
          position: m.position,
        }),
      );
    }
    case 'updateRelationship': {
      const m = mutation;
      return done(
        mutator.updateRelationship(
          {
            source: m.source,
            target: m.target,
            matchKind: m.matchKind,
            matchTitle: m.matchTitle,
            matchBidirectional: m.matchBidirectional,
            position: m.position,
          },
          {
            label: m.label,
            identity: m.identity,
            navigateTo: m.navigateTo,
            description: m.description,
            technology: m.technology,
            tags: m.tags,
            links: m.links,
            metadata: m.metadata,
            style: m.style,
          },
        ),
      );
    }
    case 'addDeploymentNode': {
      const m = mutation;
      const createdId = mutator.addDeploymentNode(m.parent ?? null, {
          block: m.block,
        extend: m.extend,
        name: m.name,
        kind: m.kind,
        declarationForm: m.declarationForm,
        title: m.title,
        summary: m.summary,
        description: m.description,
        technology: m.technology,
        tags: m.tags,
        links: m.links,
        style: m.style,
        metadata: m.metadata,
        file: m.file,
      });
      return done(createdId, [`  addDeploymentNode: created '${createdId}'`]);
    }
    case 'updateDeploymentNode':
    case 'updateDeploymentInstance': {
      const m = mutation;
      const patch = {
        title: m.title,
        summary: m.summary,
        description: m.description,
        technology: m.technology,
        tags: m.tags,
        links: m.links,
        style: m.style,
        metadata: m.metadata,
      };
      return done(
        m.op === 'updateDeploymentNode'
          ? mutator.updateDeploymentNode(m.id, { ...patch, declarationForm: m.declarationForm, kind: m.kind })
          : mutator.updateDeploymentInstance(m.id, patch),
      );
    }
    case 'renameDeploymentNode':
      return done(mutator.renameDeploymentNode(mutation.id, mutation.newName));
    case 'renameDeploymentInstance':
      return done(mutator.renameDeploymentInstance(mutation.id, mutation.newName));
    case 'moveDeploymentNode':
      return done(mutator.moveDeploymentNode(mutation.id, mutation));
    case 'moveDeploymentInstance':
      return done(mutator.moveDeploymentInstance(mutation.id, mutation));
    case 'removeDeploymentNode':
    case 'removeDeploymentInstance': {
      const m = mutation;
      const options = { cascade: m.cascade === true };
      const result =
        m.op === 'removeDeploymentNode' ? mutator.removeDeploymentNode(m.id, options) : mutator.removeDeploymentInstance(m.id, options);
      return done(
        result,
        [removedLine(m.op, `'${m.id}'`, result.removedRelationships.length)],
        cascadedLines(m.op, result.cascaded),
      );
    }
    case 'addDeploymentInstance': {
      const m = mutation;
      const createdId = mutator.addDeploymentInstance(m.node, {
        extend: m.extend,
        element: m.element,
        name: m.name,
        title: m.title,
        summary: m.summary,
        description: m.description,
        technology: m.technology,
        tags: m.tags,
        links: m.links,
        style: m.style,
        metadata: m.metadata,
      });
      return done(createdId, [`  addDeploymentInstance: created '${createdId}'`]);
    }
    case 'addDeploymentRelationship': {
      const m = mutation;
      return done(
        mutator.addDeploymentRelationship(m.source, m.target, {
          block: m.block,
          extend: m.extend,
          placement: m.placement,
          kind: m.kind,
          kindForm: m.kindForm,
          bidirectional: m.bidirectional,
          title: m.title,
          description: m.description,
          technology: m.technology,
          tags: m.tags,
          links: m.links,
          metadata: m.metadata,
          style: m.style,
          file: m.file,
        }),
      );
    }
    case 'updateDeploymentRelationship': {
      const m = mutation;
      return done(
        mutator.updateDeploymentRelationship(deploymentRelationshipSelector(m), {
          identity: m.identity,
          title: m.title,
          description: m.description,
          technology: m.technology,
          tags: m.tags,
          links: m.links,
          metadata: m.metadata,
          style: m.style,
        }),
      );
    }
    case 'removeDeploymentRelationship': {
      const m = mutation;
      return done(mutator.removeDeploymentRelationship(deploymentRelationshipSelector(m)));
    }
    case 'addDeploymentExtend': {
      const m = mutation;
      return done(mutator.addDeploymentExtend(m.node, { file: m.file, block: m.block, tags: m.tags, links: m.links, metadata: m.metadata }));
    }
    case 'removeDeploymentExtend': {
      const m = mutation;
      const result = mutator.removeDeploymentExtend({ node: m.node, file: m.file, occurrence: m.occurrence });
      return done(result, [removedLine(m.op, `'extend ${m.node}' in '${m.file}'`, result.removedRelationships.length)]);
    }
    case 'updateDeploymentExtend': {
      const { op, tags, links, metadata, ...selector } = mutation;
      const result = mutator.updateDeploymentExtend(selector, { tags, links, metadata });
      return done(result, [`  ${op}: updated an extension of '${selector.node}' in '${selector.file}'`]);
    }
    case 'editMetadataOccurrence': {
      const result = mutator.editMetadataOccurrence(mutation.owner, mutation.edit);
      return done(result, occurrenceLines(mutation.op, result));
    }
    default:
      return assertNever(mutation);
  }
}
