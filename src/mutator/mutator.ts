/**
 * LikeC4Mutator — high-level facade for reading and mutating .c4 source files.
 *
 * Usage pattern:
 *   const mutator = LikeC4Mutator.fromFiles({ 'model.c4': source });
 *   mutator.addElement('app', { name: 'newService', kind: 'service', title: 'New Service' });
 *   const updated = mutator.serialize();
 */
import { C4Parser } from '../parser/parser.js';
import { C4Query } from '../query/query.js';
import { DeploymentIndex, type DeploymentAstNode, type DeploymentDeclaration, type DeploymentExtendRef, type DeploymentRelationRef } from '../query/deployment-index.js';
import { GLOBAL_AST_TYPES, GLOBAL_NAMESPACE, GlobalsIndex, isNonEmptyGlobal } from '../query/globals-index.js';
import { ViewIndex, type ViewAstNode, type ViewDeclaration, type ViewRuleEntry, type ViewStepBlockPart, type ViewStepParent, type ViewStepStatementEntry, type ViewsBlockNode } from '../query/view-index.js';
import { buildViewInfo, buildViewsBlockInfo } from '../query/view-query.js';
import { toSourceRange } from '../query/source-range.js';
import { buildGlobalsInfo } from '../query/globals-query.js';
import { contributesSteps, ViewReferenceResolver } from '../query/view-resolver.js';
import {
  DeploymentQuery,
  deploymentDeclarationReported,
  deploymentRelationshipReportedEndpoints,
  type DeploymentElementSource,
  type DeploymentInstanceFilter,
  type DeploymentNodeFilter,
  type DeploymentRelationshipFilter,
} from '../query/deployment-query.js';
import { DeploymentResolver, type DeploymentTarget } from '../query/deployment-resolver.js';
import {
  carryReferenceRange,
  changedContributionReference,
  changedContributionReferences,
  changedRequiredReference,
  compareReferenceSnapshots,
  pairReferenceSnapshots,
  referenceLocationKey,
  referencePrefix,
  sameReferenceLocation,
  takeReferenceSnapshot,
  type CarryReferenceLocation,
  type PairingOptions,
  type ReferenceChange,
  type ReferenceLocation,
  type ReferenceRecord,
  type ReferenceSnapshot,
  type TextRange,
} from '../query/reference-snapshot.js';
import { buildReferenceCatalogue, referencePath, viewDeclarationLocation, type CatalogueEntry, type CatalogueRole, type CatalogueTarget, type ReferenceCatalogue } from '../query/reference-catalogue.js';
import { affectedNameHits, newNameCaptures, unmodelledInventory, type UnmodelledName, type UnmodelledNameClass } from '../query/unmodelled.js';
import { FLAT_INTERPRETATION, ViewBindingCheck, type EditedDeclaration, type Interpretation, type NewClause, type RewrittenText } from './view-bindings.js';
import {
  article,
  conversionField,
  evaluateViewClauses,
  finalViewsBlock,
  staticConversionItems,
  VIEW_TYPES,
  type PredicateItemCheck,
  type ViewClausePlan,
} from './view-patch.js';
import { buildFqnIndex, forEachElementDeclaration, readStrictFqnRef, resolveFqnRef, splitImportedFqn } from '../query/fqn.js';
import { isSameHierarchy } from '@likec4/core/utils';
import type { LikeC4StyleDefaults } from '@likec4/core/styles';
import { projectStyleDefaults } from '../query/style-read.js';
import { AstUtils, GrammarUtils, type AstNode, type CstNode } from 'langium';
import { kindPlaces, type KindPlace } from '../query/kind-places.js';
import { readKindSpec } from '../query/kind-specs.js';
import {
  DocumentReferenceResolver,
  WorkspaceIndex,
  mergeOrder,
  extendOccurrences,
  resolveReferenceText,
  resolveRelations,
  type ExtendRelationBlockRef,
  type ResolvedRelation,
} from '../query/workspace-index.js';
import {
  blockEntryLayout,
  buildRemovalEdit,
  collectLeaves,
  composeEdits,
  lineIndentOf,
  removalEditsForRanges,
  type BodyOwnerNode,
  type CstNodeLike,
} from './cst-helpers.js';
import { relationKind } from '../query/relation-node.js';
import {
  carryRewrittenReference,
  declarationText,
  ownedRemovalEdits,
  elementSubstitution,
  expectedPrefix,
  fullText,
  indented,
  relativeValues,
  renderMovedDeclaration,
  renamedInstances,
  Substitution,
  targetKey,
  writtenForm,
  writtenSegments,
  type PairingStage,
} from './rename-ops.js';
import { AuthoredRelationshipIndex, authoredRelationshipLocation, relationshipSite, relationFingerprint, relationIdentity, relationTitle, type AuthoredRelationshipMember, type ExtendRelationNode, type RelationIdentity } from '../query/relation-extends.js';
import { removeIndent } from '../query/likec4-text.js';
import { workspaceKey } from '../workspace/paths.js';
import { effectiveMetadataSource, readContribution, readDeclared, type Decorations } from '../query/extend-merge.js';
import type {
  MetadataOccurrenceEdit,
  MetadataOccurrenceResult,
  MetadataOwner,
  MetadataSourceInfo,
  MetadataOwnerKey,
  MetadataSubject,
  MetadataSubjectChange,
  MetadataSubjectEntry,
  SourceRange,
  DeploymentEndpoint,
  DeploymentInstanceInfo,
  DeploymentNodeInfo,
  DeploymentNodeKindDefaults,
  DeploymentRelationshipInfo,
  ElementInfo,
  ImportedElementOrigin,
  RelationshipInfo,
  SpecificationInfo,
  AuthoredExtendAddress,
  ExtendAddress,
  ViewInfo,
  ComputedViewInfo,
  ViewsBlockInfo,
  BlockInfo,
  BlockAddress,
  BlockType,
  GlobalsInfo,
  ViewRuleAddress,
  ViewAddress,
  ViewSelector,
  ViewsBlockAddress,
  ViewsBlockStyleAddress,
  GlobalWriteResult,
  GlobalType,
  ViewFlowAddress,
  ViewFlowRemovalResult,
  ViewFlowPartMoveResult,
  ViewStepAddress,
  ViewStepWriteResult,
  ViewType,
  ViewWriteResult,
  MoveViewOptions,
  MoveViewResult,
} from '../query/types.js';
import type { ParsedDocument } from '../parser/types.js';
import { checkLikeC4, checkProjectWorkspace, type ValidationRecord } from '../validation/likec4-check.js';
import { readGeneratedViews, type GeneratedViewsProject } from '../validation/generated-views-read.js';
import { flatDocumentOrder, GeneratedViewProjection, type GeneratedViewsProvider } from '../query/generated-views.js';
import { randomUUID } from 'node:crypto';
import { applyEdits, lineEndingOf, orderedTextEdits, sourceCopies, withLineEnding, type SourceCopy, type TextEdit } from './text-edit.js';
import type { LikeC4Workspace, WorkspaceProject } from '../workspace/workspace.js';
import { importBindings, readImportDeclarations, type ImportDeclaration } from '../query/import-index.js';
import { LibraryIconIndex, type CustomLibraryIcon, type LibraryIcon, type LibraryIconUse } from '../query/icon-index.js';
import {
  addLibraryIconEdit, checkRenameLibraryIconInput, isBoundTo, removeLibraryIconEdit, renameBindingViolations, renameLibraryIconEdits,
  type AddLibraryIconOptions, type LibraryIconBlock, type RemoveLibraryIconSelector, type RenameLibraryIconSelector,
} from './icon-ops.js';
import { matchesSourceAddress, type SourceAddress } from '../workspace/source-address.js';
import {
  addImportEdits, appendImportEdits, checkAddImportIntoShape, checkImportPatchShape, checkImportSelectorShape,
  importDeclarationText, removeImportEdits, updateImportEdits,
  type AddImportOptions, type ImportPatch, type RemoveImportSelector, type UpdateImportSelector,
} from './import-ops.js';
import {
  additionReferenceViolation, appendReferenceViolation, extendApplicabilityViolation, replacementReferenceViolation,
  type ProjectReferenceGeneration,
} from './import-references.js';
import { elementPlacementField, readElementTextPlacement, type TextInput } from './text-values.js';
import {
  addElementEdit,
  addElementInBodyEdit,
  updateElementEdit,
  checkDeclarationTextInputs,
  checkDeclarationUpdateForm,
  checkLogicalExtendPlacement,
  declarationHeaderEdit,
  declarationUnsetField,
  elementKindEdit,
  updateDeclarationEdits,
  deployedInstanceInlineAnchor,
  deploymentNodeInlineAnchor,
  findExtendBlocks,
  clearExtendContributionsEdits,
  type ExtendBlock,
  type AddElementOpts,
  type UpdateElementPatch,
} from './element-ops.js';
import {
  generateDeployedInstance,
  generateDeploymentExtend,
  generateDeploymentNode,
  generateDeploymentRelationship,
  generateParallel,
  generateRule,
  generateRelationship,
  relationshipConnector,
  checkRelationshipPlacements,
  type RelationshipPlacements,
  viewIncludeExpression,
  type ElementStyle,
  type RelationshipStyle,
} from './codegen.js';
import {
  checkEndpointForm,
  checkDeploymentExtendPlacement,
  checkDeploymentRelationshipIdentity,
  checkDeploymentRelationshipPlacement,
  checkDeploymentMoveTarget,
  type MoveDeploymentNodeTarget,
  type MoveDeploymentInstanceTarget,
  checkSelectorForm,
  chooseDeploymentPlacement,
  declarationBodyInsertEdit,
  deploymentInsertEdit,
  instanceDeclaration,
  instanceTargetEdits,
  isInSubtree,
  isNestedInSubtree,
  endpointText,
  extendBlocksIn,
  idsDeclaredIn,
  nodeDeclaration,
  placementContainer,
  relationEndpointInSubtree,
  selectAuthoredDeploymentExtend,
  authoredDeploymentExtendBlock,
  selectDeploymentRelationship,
  singleDeclaration,
  selectExtendBlock,
  viewReferencesIntoSubtree,
  type AddDeploymentExtendOpts,
  type AddDeploymentInstanceOpts,
  type AddDeploymentNodeOpts,
  type AddDeploymentRelationshipOpts,
  type DeploymentExtendSelector,
  type DeploymentRelationshipSelector,
  type UpdateDeploymentInstancePatch,
  type UpdateDeploymentRelationshipPatch,
  type UpdateDeploymentNodePatch,
} from './deployment-ops.js';
import {
  addRelationshipEdit,
  checkRelationshipExtendPlacement,
  removeRelationNodeEdit,
  selectedRelationshipPatchEdits,
  buildExtendRelationTitleEdit,
  checkLogicalRelationshipEndpoint,
  checkRelationshipIdentity,
  hasAuthoredRelationshipTitle,
  patchedRelationshipConnector,
  relationshipHeaderEdits,
  type RelationAstNode,
  type RelationshipIdentityPatch,
  removeExtendRelationTitle,
  extensionTitleLiteral,
  relationPatchEdits,
  type UpdateRelationshipMatcher,
  type UpdateRelationshipPatch,
} from './relationship-ops.js';
import {
  RelationshipAmbiguityError,
  checkRelationshipExtendSelector,
  positionOf,
  selectRelationship,
  type RelationshipCandidate,
  type RelationshipPosition,
  type RelationshipSelector,
  type RelationshipExtendSelector,
  type SelectedRelationship,
} from './relationship-selector.js';
import {
  addViewEdit,
  addGroupRuleEdits,
  addViewRuleEdits,
  updateViewRuleEdits,
  moveViewRuleEdits,
  removeViewRuleEdit,
  replaceViewRuleEdit,
  extendsParent,
  extendsParentDeclaration,
  updateViewEdits,
  viewClauseEdits,
  viewTypeKeywordEdits,
  moveViewToBlockEdits,
  viewsBlockFolderEdit,
  addViewsBlockStyleEdits,
  type GenerateViewOpts,
  type UpdateViewPatch,
} from './view-ops.js';
import {
  isInsideRule,
  isOwnRuleBoundary,
  requireDynamicView,
  ruleAt,
  ruleBoundary,
  ruleInsertion,
  stepAt,
  stepBoundary,
  blockStyleListAt,
  checkViewSelector,
  ruleTargetList,
  selectView,
  selectorText,
  stepPartAt,
  viewName,
  viewsBlockAt,
  viewsBlockStyleAt,
  type RuleTargetList,
  type StepPathScope,
  type ViewSelectionContext,
} from './view-address.js';
import { containerAllows, viewContainer } from './rule-specs.js';
import {
  checkActivatedStep,
  checkForwardViewHop,
  checkViewStep,
  checkWrittenHop,
  flowTitleEdits,
  flowRemoval,
  insertStepEdits,
  isOwnBoundary,
  keptBefore,
  outerFlowRemovals,
  partTransfer,
  pathAfterFlowRemoval,
  planFlowRemoval,
  stepBoundaryAfterRemoval,
  stepPlacementIssue,
  stepTransfer,
  topLevelInsertion,
  stepInsertion,
  stepText,
  updateStepEdits,
  validateStepTransfer,
  writtenStep,
  type ImplicitFlowRemoval,
  type StepInsertion,
  type StepUpdate,
  type ViewStepPatch,
  type ViewStepSpec,
} from './step-ops.js';
import {
  checkFlowAddress,
  checkFlowPath,
  checkFlowTitlePatch,
  checkInitialViewSteps,
  checkStepOptions,
  checkParallelOptions,
  checkStructuredStep,
  checkViewFlowPartSpec,
  checkViewFlowSpec,
  flowPartInsertionEdits,
  movedPartInsertionEdits,
  renderViewFlow,
  renderViewFlowPart,
  type AuthoredChainLocation,
  type ViewAuthoredFlowPartSpec,
  type ViewAuthoredFlowSpec,
  type ViewAuthoredStatement,
  type ViewFlowTitlePatch,
} from './flow-ops.js';
import {
  chainHopState, checkChainAddress, checkChainSegmentInput, checkHopAddress, checkSurvivingHops, checkViewChain, checkViewChainSpec,
  insertHopEdits, removeHopEdits, renderViewChain, survivingHopKinds, type ViewChainAddress, type ViewChainFirstSegmentSpec,
  type ViewChainSegmentAddress, type ViewChainSegmentSpec, type ViewChainSpec,
} from './chain-ops.js';
import { addressedPlacement, checkPlacementAddress, destinationField, blockAt, blockInsertEdit, chooseBlockPlacement, emptyBlockEdit, topLevelBlocks, viewsBlockByFolder, viewsFolder, type BlockPlacement, type TopLevelBlockNode } from './block-placement.js';
import {
  addGlobalRuleEdits,
  checkGlobalDefinition,
  checkGlobalName,
  generateGlobalDefinition,
  globalDefinitionAt,
  globalNameNode,
  globalGroup,
  globalRuleAt,
  globalTargetListAt,
  GLOBAL_TYPE_NAMES,
  type GlobalDefinitionSpec,
  type GlobalRuleAddress,
  type GlobalStylePatch,
  type GlobalStyleSpec,
} from './global-ops.js';
import {
  colorConstructRange,
  colorNameRange,
  customColorReferences,
  generateKind,
  generateTag,
  KIND_PATCH_KEYS,
  specificationDeclarations,
  updateColorEdit,
  updateKindEdits,
  updateTagColorEdits,
  type AddKindOpts,
  type AddTagOpts,
  type KindType,
  type UpdateKindPatch,
  type UpdateTagPatch,
} from './specification-ops.js';
import { commentRanges, isDeclarableName, isInheritedColorName, isLibraryIconName, isSingleImport, isSpecificationName, libraryIconNames, parseTagColor, type SpecificationDeclarationType } from '../parser/grammar.js';
import {
  authoredExtendDocument,
  checkExtendAddress,
  checkExtendContributionPatch,
  contributesAnything,
  generateElementExtend,
  generateRelationExtend,
  mergeIntoExtendEdits,
  newContributions,
  patchAuthoredExtend,
  selectAuthoredExtend,
  authoredExtendLocations,
  selectAuthoredElementExtend,
  authoredElementExtendBlock,
  selectAuthoredExtendBlock,
  type AuthoredExtendBlock,
  syntaxDiagnostics,
  type AddElementExtendOpts,
  type AddRelationshipExtendOpts,
  type ExtendContributions,
  type ExtendContributionPatch,
  type ElementExtendSelector,
  type SelectedAuthoredExtend,
} from './extend-ops.js';
import { BodyInsertions } from './body-layout.js';
import { getNodeIndent } from './indent.js';
import { checkBraceBalance } from './brace-balance.js';
import { metadataBlocks, normalizedMetadataValue, type MetadataMap, type MetadataSourceMap } from './metadata-ops.js';
import {
  checkOccurrenceEdit,
  checkOccurrenceValue,
  checkRepresentable,
  insertOccurrenceEdits,
  removeOccurrenceEdits,
  resolveOccurrenceAddress,
  setOccurrenceEdits,
} from './metadata-occurrence.js';
import { checkMetadataOwnerShape } from './metadata-owner.js';
import { readMetadataSource } from './metadata-source.js';
import type { MetadataInput, MetadataPatch } from './metadata-values.js';
import { authoredCutDependents, planCascade, planNavigateToCascade, type CascadePlan } from './cascade-ops.js';
import {
  AuthoredExtendError,
  InvalidWriteError,
  ViewIdentityError,
  type IncompatibleItem,
  ReferencedRemovalError,
  type RelatedConstruct,
  type RemovalReference,
  checkAutoLayout,
  checkBodyIcon,
  checkColorLiteral,
  validColorLiteral,
  checkViewsFolder,
  checkElementName,
  checkFile,
  checkKind,
  checkMetadata,
  checkReferenceForm,
  checkReferenceInput,
  checkStyle,
  checkDeclarationStylePatch,
  checkTagColor,
  checkTags,
  checkLinks,
  checkNewViewId,
  checkNewViewVariant,
  checkViewVariant,
  checkViewId,
  checkViewRule,
  checkRuleSpec,
  checkRulePatch,
  autoLayoutPatchShape,
  dropsConsumingViews,
  isInRelationExpression,
  projectReferenceError,
  type ViewRuleText,
  MetadataOccurrenceError,
  withFieldPrefix,
} from './write-checks.js';
import type {
  GlobalRuleItemAddress,
  GlobalTargetAddress,
  GlobalTargetListAddress,
  RuleItemPatch,
  RulePartAddress,
  StyleRuleSpec,
  ViewRuleItemAddress,
  ViewRulePatch,
  ViewRuleUpdatePatch,
  ViewRuleSpec,
  ViewRuleTargetAddress,
  ViewsBlockStyleTargetAddress,
} from './rule-specs.js';
import {
  compositeAddressShape,
  BLOCK_TYPES,
  blockTypeShape,
  globalTargetListShape,
  globalNameShape,
  globalTypeShape,
  itemPatchShape,
  itemTextShape,
  partAddressShape,
  ruleAddressShape,
  targetTextShape,
  viewsBlockAddressShape,
} from './part-inputs.js';
import { addTargetEdits, removeTargetEdits, updateTargetEdits, type TargetPlace } from './target-ops.js';
import { addItemEdits, itemRule, removeItemEdits, updateItemEdits, type ItemPlace, type ItemWrite } from './item-ops.js';

export type { AddElementOpts, UpdateElementPatch };
export type { AddDeploymentNodeOpts, UpdateDeploymentNodePatch };
export type { MoveDeploymentNodeTarget, MoveDeploymentInstanceTarget };
export type { AddDeploymentInstanceOpts, UpdateDeploymentInstancePatch };
export type { AddDeploymentRelationshipOpts, DeploymentRelationshipSelector, UpdateDeploymentRelationshipPatch };
export type { AddDeploymentExtendOpts, DeploymentExtendSelector };
export type { ElementStyle };
export type { RelationshipStyle };
export type { UpdateRelationshipMatcher, UpdateRelationshipPatch };
export type { RelationshipCandidate, RelationshipPosition, RelationshipSelector };
export { RelationshipAmbiguityError };

/** Result of {@link LikeC4Mutator.removeRelationship}. */
export interface RemoveRelationshipResult {
  /** Files whose text changed, in load order: the relationship's, and those of removed orphaned `extend` blocks */
  changedFiles: string[];
}

/**
 * Options of {@link LikeC4Mutator.addView}: the view fields of the code
 * generator (`id`, `type`, `target` — the `of` element —, `extends`,
 * `title`, `description`, `includes`, `autoLayout`), the creation fields
 * `tags`, `links` and `variant` (lc4m-59 US-3) and the `file` to write the
 * view to (a loaded file; see {@link LikeC4Mutator.addView}).
 */
export type AddViewOpts = Omit<GenerateViewOpts, 'indent'> & {
  /** The view's tags, declared tags only, as `updateView` writes them */
  tags?: string[];
  /** The view's links, each a URL with an optional label, as `updateView` writes them */
  links?: Array<{ url: string; label?: string }>;
  /** A dynamic view's display variant */
  variant?: 'diagram' | 'sequence';
  /** The initial authored steps, chains and flows of a dynamic view, in order. */
  steps?: ViewAuthoredStatement[];
  file?: string;
  /** Append to this existing views block. Its file and folder must match any explicit selectors. */
  block?: BlockAddress;
  /**
   * The folder of the block the view goes into (D180): the first `views`
   * block of the chosen file with that folder, else a new one at its end;
   * `null`, `''` or a blank folder mean a block without folder
   */
  folder?: string | null;
};

/**
 * Options of {@link LikeC4Mutator.addView} for an unnamed element view
 * (lc4m-59 US-2): those of {@link AddViewOpts}, with `id` `null` — the
 * explicit request for a view without a name — and `type` `'element'`, the
 * only view type the grammar allows without a name.
 */
export type AddUnnamedViewOpts = Omit<AddViewOpts, 'id' | 'type' | 'steps'> & { id: null; type: 'element' };

/** Result of {@link LikeC4Mutator.addView} for an unnamed element view. */
export interface AddUnnamedViewResult {
  /** The new view's address, in the numbering of its file after the write */
  address: ViewAddress;
}
export type { UpdateViewPatch };
export type { ViewStepPatch, ViewStepSpec };

/**
 * Result of {@link LikeC4Mutator.removeElement}.  Lists every relationship
 * that was removed along with the element: those whose source or target is
 * the deleted element or one of its descendants (in any file), and those
 * declared inside the deleted element's body or inside a removed `extend`
 * block of its subtree.  `source` / `target` are absolute FQNs.
 */
export interface RemoveElementResult {
  removedRelationships: Array<{ source: string; target: string; title?: string }>;
  /**
   * The deployment relationships the removal closure removed with the
   * instances of the subtree — those with an endpoint in such an instance or
   * stepping through an instance into the subtree, and those declared in
   * such an instance — listed as `removeDeploymentInstance` reports them
   * (D124).  Present only when the closure removed one, so only with
   * `cascade: true`.
   */
  removedDeploymentRelationships?: Array<{ source: DeploymentEndpoint; target: DeploymentEndpoint; title?: string }>;
  /**
   * Only with `cascade: true` (D112): every reference the cascade removed
   * with its construct, in LikeC4's document order, positions in the state
   * before the write.  Absent without `cascade`.
   */
  cascaded?: CascadedReference[];
  /** Nonempty cleanup ledger. Each path is in its named view before removal. */
  implicitFlowRemovals?: ImplicitFlowRemoval[];
}

/** Result of {@link LikeC4Mutator.renameElement}. */
export interface RenameElementResult {
  /** The element's FQN after the write */
  fqn: string;
  /**
   * Files whose text changed, without duplicates, in the order the files
   * were loaded: the file of the declaration and every file with a
   * rewritten reference.  Describes the in-memory state: nothing is written
   * to disk.
   */
  changedFiles: string[];
}

export type { AddKindOpts, KindLink, KindType, UpdateKindPatch } from './specification-ops.js';
export type { AddElementExtendOpts, AddRelationshipExtendOpts, ExtendContributions } from './extend-ops.js';

/** Result of {@link LikeC4Mutator.addElementExtend} and {@link LikeC4Mutator.addRelationshipExtend}. */
export interface AddExtendResult {
  /** Files whose text changed, in the order the files were loaded; nothing is written to disk */
  changedFiles: string[];
  /** Whether the contributions were merged into an existing block of the file (FR-050) instead of a new block */
  merged: boolean;
}

/** Result of a write of the specification ({@link LikeC4Mutator.addKind}, {@link LikeC4Mutator.updateKind}, {@link LikeC4Mutator.addTag}). */
export interface SpecificationWriteResult {
  /** Files whose text changed, in the order the files were loaded; nothing is written to disk */
  changedFiles: string[];
}

interface ColorSite {
  file: string;
  offset: number;
  end: number;
  editable: boolean;
  place: RelatedConstruct;
}

interface ColorSites {
  declarations: Array<ColorSite & { node: ReturnType<typeof specificationDeclarations>[number] }>;
  references: Array<ColorSite & ReturnType<typeof customColorReferences>[number]>;
  imports: RelatedConstruct[];
  unrecovered: RelatedConstruct[];
  diagnostics: RelatedConstruct[];
}

/** Mutually exclusive strategies for uses of a custom color. */
export interface RemoveColorOptions {
  /** Another declared custom color or a theme token. Checked even for an unused color. */
  replacement?: string;
  /** Remove each referencing property or tag color clause, keeping its owner. */
  cascade?: boolean;
}

/** The reference token's one-based position before removal and its enclosing style context. */
export interface CascadedColorReference extends Pick<RemovalReference, 'file' | 'line' | 'column' | 'view' | 'viewsBlock' | 'global'> {
  role: 'color-reference' | 'icon-color-reference';
}

/** Files edited by color removal, plus the individual uses removed by an explicit cascade. */
export interface RemoveColorResult extends SpecificationWriteResult {
  /** Present only for `cascade: true`, empty for an unused color. */
  cascaded?: CascadedColorReference[];
}

/** Where {@link LikeC4Mutator.moveElement} moves an element. */
export interface MoveElementTarget {
  /** The new parent's FQN, or null for the top level of a `model` block */
  parent: string | null;
  /**
   * For a move to the top level: the loaded file whose first `model` block
   * (created when it has none) takes the element; its current file when
   * omitted.  Not accepted with a parent, whose declaration decides the file.
   */
  file?: string;
  /** Select an existing model block for a top-level move. Incompatible with a parent or extension. */
  block?: BlockAddress;
  /** Put the child inside this authored extension of its new parent. */
  extend?: ExtendAddress;
}

/** Result of {@link LikeC4Mutator.moveElement}. */
export type MoveElementResult = RenameElementResult;

/** A reference a cascade removed with its construct; positions are 1-based, in the state before the write. */
export interface CascadedReference {
  file: string;
  line: number;
  column: number;
  role: CatalogueRole;
}

/** Options of the removals of US-1 and US-2 (lc4m-15.30). */
export interface RemoveOptions {
  /**
   * Remove the constructs that refer to what is removed, as FR-001 says,
   * instead of rejecting the removal (D54).  References the cascade cannot
   * edit still reject it.
   */
  cascade?: boolean;
}

/**
 * Result of {@link LikeC4Mutator.updateElement}.
 */
export interface UpdateElementResult {
  /**
   * Files whose text changed, without duplicates, in the order the files
   * were loaded.  Besides the file of the declaration this includes files
   * whose `extend` blocks lost tags, links or metadata keys.  Empty when the
   * update changed nothing.  Describes the in-memory state: nothing is
   * written to disk.
   */
  changedFiles: string[];
}

/**
 * Result of {@link LikeC4Mutator.updateDeploymentNode}.
 */
export interface UpdateDeploymentNodeResult {
  /**
   * Files whose text changed, without duplicates, in the order the files
   * were loaded: the file of the node's declaration and files whose
   * `extend <node>` blocks lost tags, links or metadata keys.  Empty when the
   * update changed nothing.  Describes the in-memory state: nothing is
   * written to disk.
   */
  changedFiles: string[];
}

/** Final deployment id and files changed by an authored identity edit, in load order. */
export interface DeploymentIdentityResult {
  id: string;
  changedFiles: string[];
}

/**
 * Result of {@link LikeC4Mutator.updateDeploymentInstance}.
 */
export interface UpdateDeploymentInstanceResult {
  /**
   * Files whose text changed: the file of the instance's declaration, or
   * none when the update changed nothing.  Describes the in-memory state:
   * nothing is written to disk.
   */
  changedFiles: string[];
}

/**
 * Result of {@link LikeC4Mutator.updateDeploymentRelationship}.
 */
export interface UpdateDeploymentRelationshipResult {
  /**
   * Files whose text changed: the file of the relationship, or none when
   * the update changed nothing.  Describes the in-memory state: nothing is
   * written to disk.
   */
  changedFiles: string[];
}

/**
 * Result of {@link LikeC4Mutator.removeDeploymentNode}.  Lists every
 * deployment relationship removed with the node, as
 * {@link LikeC4Mutator.listDeploymentRelationships} reported it before the
 * removal: endpoints as deployment ids (plus the element FQN when an
 * endpoint steps into an instance's element) and the title.
 */
export interface RemoveDeploymentNodeResult {
  removedRelationships: Array<{ source: DeploymentEndpoint; target: DeploymentEndpoint; title?: string }>;
  /**
   * Only with `cascade: true` (D112): every reference the cascade removed
   * with its construct, as {@link RemoveElementResult.cascaded}.  Absent
   * without `cascade`.
   */
  cascaded?: CascadedReference[];
}

/**
 * Result of {@link LikeC4Mutator.removeDeploymentInstance}: the deployment
 * relationships removed with the instance, as for
 * {@link RemoveDeploymentNodeResult}.
 */
export type RemoveDeploymentInstanceResult = RemoveDeploymentNodeResult;

/**
 * Result of {@link LikeC4Mutator.removeDeploymentExtend}: the deployment
 * relationships removed with the block — those declared in it and those
 * whose endpoint was declared in it — listed as for
 * {@link RemoveDeploymentNodeResult}.
 */
export type RemoveDeploymentExtendResult = RemoveDeploymentNodeResult;

/**
 * Result of {@link LikeC4Mutator.removeDeploymentRelationship}: the one
 * relationship removed, listed as for {@link RemoveDeploymentNodeResult}.
 */
export type RemoveDeploymentRelationshipResult = RemoveDeploymentNodeResult;

/**
 * Result of {@link LikeC4Mutator.updateRelationship}.
 */
export interface UpdateRelationshipResult {
  /**
   * Files whose text changed, without duplicates, in the order the files
   * were loaded: the file of the relationship and files whose
   * `extend a -> b { ... }` blocks lost tags, links or metadata keys or got
   * the new title.  Empty when the update changed nothing.  Describes the
   * in-memory state: nothing is written to disk.
   */
  changedFiles: string[];
}

/**
 * The 1-based position at the end of `source`: its last line (a final line
 * end starts an empty last line; `\n`, `\r\n` and `\r` end a line, as in LSP)
 * and the column after its last character.
 */
function endOfFile(source: string): { line: number; column: number } {
  const lines = source.split(/\r\n|\r|\n/);
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

/** Whether a 1-based line or column of a parse error is a real position. */
function hasPosition(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

/**
 * Programmatic read/write access to a set of LikeC4 source files.
 *
 * All mutations are text-level: each operation computes a TextEdit (or list of
 * edits), applies them to the in-memory source string, then re-parses so that
 * subsequent operations work against a fresh AST.
 */
export class LikeC4Mutator {
  /** filename -> current source text */
  private sources: Map<string, string>;
  private revisions = new Map<string, number>();
  private addressIssuer?: string;
  private parser: C4Parser;
  /** filename -> latest parsed document in the selected model */
  private documents: Map<string, ParsedDocument>;
  /** Loaded context outside the selected model, retained for workspace syntax validation. */
  private readonly providerDocuments = new Map<string, ParsedDocument>();
  private boundProject: WorkspaceProject | undefined;
  private presentation?: LikeC4StyleDefaults;
  private projectInventory?: readonly WorkspaceProject[];
  private projectIndexes?: ReadonlyMap<string, WorkspaceIndex>;
  private editableFiles: ReadonlySet<string> | undefined;
  /** filename -> latest C4Query */
  private queries: Map<string, C4Query>;
  private importedElements?: Map<string, { query: C4Query; origin: Omit<ImportedElementOrigin, 'range'> }>;
  private icons?: LibraryIconIndex;
  /** Element index over all documents, used to resolve relationship endpoints */
  private workspace: WorkspaceIndex;
  /** Deployment model index over all documents */
  private deployments: DeploymentIndex;
  /** View index over all documents */
  private views: ViewIndex;
  /** Globals index of the current documents */
  private globals: GlobalsIndex;
  /** Resolver of view references over the current indices; dropped when they are rebuilt */
  private viewReferenceResolver: ViewReferenceResolver | undefined;
  /** Reference catalogue of the current indices; dropped when they are rebuilt */
  private catalogue: ReferenceCatalogue | undefined;
  /** Unmodelled-name inventory of the current documents; dropped when they are reparsed */
  private unmodelled: UnmodelledName[] | undefined;
  /** P3 over the state of the view index it was built for */
  private generatedViews: { views: ViewIndex; projection: GeneratedViewProjection } | undefined;
  /** Reads of the deployment model */
  private deploymentQuery: DeploymentQuery;

  constructor(files: Record<string, string>) {
    this.parser = new C4Parser();
    this.sources = new Map(Object.entries(files));
    this.documents = new Map();
    this.queries = new Map();
    this.workspace = new WorkspaceIndex([]);
    this.deployments = new DeploymentIndex([]);
    this.views = new ViewIndex([]);
    this.globals = new GlobalsIndex([]);
    this.deploymentQuery = this.createDeploymentQuery();
    if (this.sources.size > 0) this.parseAll();
  }

  /**
   * Create a mutator from a record of filename → source-text pairs.
   */
  static fromFiles(files: Record<string, string>): LikeC4Mutator {
    return new LikeC4Mutator(files);
  }

  static fromWorkspace(workspace: LikeC4Workspace, selection?: string): LikeC4Mutator {
    const project = workspace.select(selection);
    const mutator = new LikeC4Mutator({});
    mutator.boundProject = project;
    mutator.presentation = projectStyleDefaults(project.config);
    mutator.projectInventory = workspace.projects;
    mutator.editableFiles = new Set(project.editableFiles);
    mutator.sources = new Map(Object.entries(workspace.sources));
    for (const file of project.files) {
      mutator.documents.set(file, mutator.parser.parse(workspace.sources[file]!));
    }
    for (const [file, source] of mutator.sources) {
      if (!mutator.documents.has(file)) mutator.providerDocuments.set(file, mutator.parser.parse(source));
    }
    mutator.rebuildQueries();
    return mutator;
  }

  get project(): WorkspaceProject | undefined {
    return this.boundProject;
  }

  /** Physical custom declarations and the installed built-in icon names. */
  listLibraryIcons(options?: { kind?: LibraryIcon['kind'] }): LibraryIcon[] {
    return structuredClone(this.libraryIcons().list(options?.kind));
  }

  /** Declaration to which a qualified library icon name resolves. */
  getLibraryIcon(name: string): LibraryIcon | null {
    return structuredClone(this.libraryIcons().get(name));
  }

  /** Authored library icon references across the active physical documents. */
  listLibraryIconUses(options?: { name?: string; file?: string }): LibraryIconUse[] {
    return structuredClone(this.libraryIcons().uses.filter(use =>
      (options?.name === undefined || use.name === options.name) && (options?.file === undefined || use.file === options.file)));
  }

  /** Add one custom declaration to an editable file. */
  addLibraryIcon(options: AddLibraryIconOptions): { changedFiles: string[] } {
    const placement = chooseBlockPlacement<LibraryIconBlock>('likec4lib', this.editableDocuments(), options?.file);
    const { name } = options;
    if (typeof name !== 'string' || !isLibraryIconName(name)) {
      throw new InvalidWriteError('name', `${JSON.stringify(name)} is not one qualified library icon token`);
    }
    if (this.libraryIcons().get(name)) throw new InvalidWriteError('name', `library icon '${name}' is already defined`);
    const { file } = placement;
    const edit = addLibraryIconEdit(this.document(file), placement, name);
    return { changedFiles: refusedOn('file', () => this.applyEditGroups(new Map([[file, [edit]]]))) };
  }

  /** Remove one editable custom declaration, keeping every surviving icon binding. */
  removeLibraryIcon(selector: RemoveLibraryIconSelector): { changedFiles: string[] } {
    const address = selector?.address;
    const field = address !== undefined ? 'address' : 'name';
    if (address !== undefined && (selector.name !== undefined || selector.file !== undefined)) {
      throw new InvalidWriteError(field, 'supply an address or a name and optional file');
    }
    const before = this.libraryIcons();
    const icon = this.selectLibraryIcon(selector, field);
    const { file } = icon;
    const doc = this.document(file);
    const edit = removeLibraryIconEdit(doc, icon);
    const verify: VerifyReferenceGeneration = (_snapshot, _catalogue, documents) => {
      const carry = carryLocations(new Map([[file, copiedFileRanges(doc.fullText, [edit])]]));
      const after = this.indexLibraryIcons(documents);
      const related: RelatedConstruct[] = [];
      for (const use of before.uses) {
        if (use.name !== icon.name || use.target?.kind !== 'custom') continue;
        const location = carry(use);
        if (!location) continue;
        const next = after.get(use.name);
        if (next?.kind === 'custom' && sameReferenceLocation(use.target, next, carry)) continue;
        related.push(this.iconUseLocation(use));
      }
      if (related.length > 0) throw new InvalidWriteError(field, `removing '${icon.name}' would change a surviving library icon reference`, related);
    };
    return { changedFiles: refusedOn(field, () => this.applyEditGroups(new Map([[file, [edit]]]), field, undefined, verify)) };
  }

  /**
   * Rename one custom declaration by address or unique name and optional file.
   * Rewrites only references bound to that occurrence across all loaded projects.
   * Checks selector shape (including address fields), then newName, selection
   * (address or name) and ownership (address or file). An unchanged name then
   * returns no changed files. Invalid tokens, built-ins and collisions fail on
   * newName, inaccessible references on the selector, and capture on newName.
   * Syntax and remaining binding failures reject the selector before publication.
   * Derived values such as inferred technology follow the new icon name.
   */
  renameLibraryIcon(selector: RenameLibraryIconSelector, newName: string): { changedFiles: string[] } {
    checkRenameLibraryIconInput(selector, newName);
    const field = selector.address !== undefined ? 'address' : 'name';
    const icon = this.selectLibraryIcon(selector, field);
    if (newName === icon.name) return { changedFiles: [] };
    if (!isLibraryIconName(newName)) {
      throw new InvalidWriteError('newName', `${JSON.stringify(newName)} is not one qualified library icon token`);
    }
    if (libraryIconNames().has(newName)) throw new InvalidWriteError('newName', `'${newName}' is a built-in library icon`);
    const before = this.libraryIcons();
    if (before.hasCustom(newName)) throw new InvalidWriteError('newName', `library icon '${newName}' is already defined`);

    const bound = before.uses.filter(use => isBoundTo(use, icon));
    const locations = (uses: LibraryIconUse[]) => uses.map(use => this.iconUseLocation(use));
    const editable = this.editableFiles;
    if (editable) {
      const blocked = bound.filter(use => !editable.has(use.file));
      if (blocked.length) throw new InvalidWriteError(field, `references to '${icon.name}' are not editable`, locations(blocked));
    }
    const checkCapture = (uses: LibraryIconUse[]) => {
      if (uses.length) throw new InvalidWriteError('newName', `'${newName}' would capture existing icon references`, locations(uses));
    };
    checkCapture(before.uses.filter(use => use.name === newName && use.target === null));

    const edits = renameLibraryIconEdits(icon, bound, newName);
    const verify: VerifyReferenceGeneration = (_snapshot, _catalogue, documents) => {
      const after = this.indexLibraryIcons(documents);
      const { captured, changed } = renameBindingViolations(before, after, icon, newName, edits);
      checkCapture(captured);
      if (changed.length) throw new InvalidWriteError(field, 'renaming would change library icon bindings', locations(changed));
    };
    return { changedFiles: refusedOn(field, () => this.applyEditGroups(edits, field, undefined, verify)) };
  }

  private selectLibraryIcon(selector: RemoveLibraryIconSelector, field: string): CustomLibraryIcon {
    const address = selector?.address;
    const matches = this.libraryIcons().declarations.filter(icon => address !== undefined
      ? address && matchesSourceAddress(address, icon.address)
      : icon.name === selector?.name && (selector.file === undefined || selector.file === icon.file));
    if (matches.length !== 1) throw new InvalidWriteError(field, 'the selector must identify one current custom icon declaration');
    const icon = matches[0]!;
    this.requireEditable(icon.file, address !== undefined ? 'address' : 'file');
    return icon;
  }

  private iconUseLocation({ file, range }: LibraryIconUse): RelatedConstruct {
    const project = this.projectInventory?.find(member => member.files.includes(file))?.id ?? 'default';
    return { file, line: range.line + 1, column: range.column + 1, project, range: { ...range }, construct: 'project-reference' };
  }

  private libraryIcons(): LibraryIconIndex {
    return this.icons ??= this.indexLibraryIcons(this.documents);
  }

  private indexLibraryIcons(selected: ReadonlyMap<string, ParsedDocument>): LibraryIconIndex {
    const project = this.boundProject?.id ?? 'default';
    const issuer = this.addressIssuer ??= randomUUID();
    return new LibraryIconIndex(new Map([...this.providerDocuments, ...selected]), project,
      file => ({ issuer, version: this.revisions.get(file) ?? 0 }));
  }

  /** Import declarations in the selected model, in source order. */
  listImports(): ImportDeclaration[] {
    const project = this.boundProject?.id ?? 'default';
    const issuer = this.addressIssuer ??= randomUUID();
    return [...this.documents].flatMap(([file, doc]) =>
      readImportDeclarations(doc, file, project, { issuer, version: this.revisions.get(file) ?? 0 }, this.projectIndexes));
  }

  /**
   * Import one provider root into an editable source file, preserving existing
   * reference bindings. Without `into`, a binding conflict is refused on `name`.
   * With `into`, append to the declaration containing that current import address.
   * `project` must match its provider, `file` must agree when given, and
   * `form` is refused. A stale address, invalid edited file or changed
   * reference binding is refused on `into`.
   */
  addImport(options: AddImportOptions): { changedFiles: string[] } {
    if (options?.into !== undefined) return this.appendAddressedImport(options, options.into);
    const { file } = chooseBlockPlacement('model', this.editableDocuments(), options?.file);
    const provider = this.projectIndexes?.get(options?.project);
    if (!provider || options.project === this.boundProject?.id) throw new InvalidWriteError('project', 'select another loaded provider project');
    if (typeof options.name !== 'string' || !isDeclarableName(options.name) || !provider.rootDeclaration(options.name)) {
      throw new InvalidWriteError('name', `'${options.name}' is not a unique model root of '${options.project}'`);
    }
    if (options.form !== undefined && options.form !== 'single' && options.form !== 'list') {
      throw new InvalidWriteError('form', 'choose single or list');
    }
    const declarations = this.listImports().filter(declaration => declaration.file === file);
    if (declarations.some(declaration => declaration.items.some(item => item.name === options.name))) {
      throw new InvalidWriteError('name', `an import named '${options.name}' is already written in '${file}'`);
    }
    const edits = addImportEdits(this.document(file), declarations, options);
    const expected = `@${options.project}.${options.name}`;
    const verify: VerifyReferenceGeneration = (_snapshot, catalogue) => {
      const item = catalogue.entries().find(entry => entry.file === file && entry.role === 'import-item' && entry.text === options.name);
      if (!item?.target || !('model' in item.target) || item.target.model !== expected) {
        throw new InvalidWriteError('name', `the written import does not resolve to '${expected}'`);
      }
    };
    const verification: ProjectEditVerification = {
      each: () => {},
      complete: () => {},
      selectedComparison: (_documents, before, after, carry) => {
        const violation = additionReferenceViolation(before, after, carry);
        if (violation) throw projectReferenceError(after.catalogue.project!, 'name', violation.entry, 'would change its binding');
      },
    };
    return { changedFiles: refusedOn('name', () =>
      this.applyEditGroups(new Map([[file, edits]]), 'name', undefined, verify, undefined, undefined, verification)) };
  }

  private appendAddressedImport(options: AddImportOptions, into: SourceAddress): { changedFiles: string[] } {
    checkAddImportIntoShape(options);
    const selected = this.boundProject;
    if (!selected) throw new InvalidWriteError('into', 'bind a workspace project before editing imports');
    const declarations = this.listImports();
    const matches = declarations.flatMap(declaration =>
      declaration.items.filter(item => matchesSourceAddress(into, item.address)).map(() => declaration));
    if (matches.length !== 1) throw new InvalidWriteError('into', 'the address must identify one current import occurrence');
    const declaration = matches[0]!;
    const { file } = declaration;
    this.requireEditable(file, 'into');
    const { project, name } = options;
    if (project !== declaration.project) throw new InvalidWriteError('project', 'must match the addressed declaration provider');
    const provider = this.projectIndexes?.get(project);
    if (!provider || project === selected.id) throw new InvalidWriteError('project', 'select another loaded provider project');
    if (!isDeclarableName(name) || !provider.rootDeclaration(name)) {
      throw new InvalidWriteError('name', `'${name}' is not a unique model root of '${project}'`);
    }
    if (declarations.some(candidate => candidate.file === file && candidate.items.some(item => item.name === name))) {
      throw new InvalidWriteError('name', `an import named '${name}' is already written in '${file}'`);
    }
    const doc = this.document(file);
    const edits = appendImportEdits(doc, declaration, name, 'into');
    const expected = `@${project}.${name}`;
    const verify: VerifyReferenceGeneration = (snapshot, catalogue, documents, workspace) => {
      const items = readImportDeclarations(documents.get(file)!, file, selected.id)
        .flatMap(candidate => candidate.items).filter(item => item.name === name);
      const added = items.length === 1 && catalogue.uniqueWithin(file, 'import-item', items[0]!.range);
      if (!added || !added.target || !('model' in added.target) || added.target.model !== expected) {
        throw new InvalidWriteError('name', `the written import does not resolve to '${expected}'`);
      }
      const before = { snapshot: this.referenceSnapshot(), catalogue: this.referenceCatalogue(), workspace: this.workspace };
      const carry = carryLocations(new Map([[file, copiedFileRanges(doc.fullText, edits)]]));
      const violation = appendReferenceViolation(before, { snapshot, catalogue, workspace }, carry, added);
      if (violation) throw projectReferenceError(selected.id, 'into', violation.entry, 'would change its binding');
    };
    const verification = { each: () => {}, complete: () => {} };
    return { changedFiles: refusedOn('into', () =>
      this.applyEditGroups(new Map([[file, edits]]), 'into', undefined, verify, undefined, undefined, verification)) };
  }

  /** Remove one import occurrence by source address or by its unique written provider/name/file. */
  removeImport(selector: RemoveImportSelector): { changedFiles: string[] } {
    const byAddress = selector?.address !== undefined;
    const field = byAddress ? 'address' : 'name';
    if (!this.boundProject) throw new InvalidWriteError(field, 'bind a workspace project before editing imports');
    if (byAddress && (selector.name !== undefined || selector.project !== undefined || selector.file !== undefined)) {
      throw new InvalidWriteError('address', 'supply an address or a provider/name selector');
    }
    if (!byAddress && typeof selector?.project !== 'string') throw new InvalidWriteError('project', 'supply the written provider ID');
    const { declaration, item, entries } = this.selectImportOccurrence(selector, byAddress);
    const { file } = declaration;
    const doc = this.document(file);
    const edits = removeImportEdits(doc, declaration, item);
    const siblings = entries.filter(entry => entry.item !== item && entry.declaration.file === file && entry.item.name === item.name);
    const verify: VerifyReferenceGeneration | undefined = siblings.length > 0 ? (after) => {
      const carry = carryLocations(new Map([[file, copiedFileRanges(doc.fullText, edits)]]));
      const at = new Map(after.records.map(record => [JSON.stringify([record.file, record.offset, record.role]), record]));
      for (const old of this.referenceSnapshot().records) {
        if (old.target) continue;
        const location = carry({ file: old.file, range: old.entry.range });
        if (!location) continue;
        const next = at.get(JSON.stringify([location.file, location.range.offset, old.role]));
        if (!next?.entry.importBinding || !siblings.some(({ item }) => sameReferenceLocation({ file, range: item.range }, next.entry.importBinding, carry))) continue;
        throw projectReferenceError(this.boundProject!.id, field, old.entry, 'would bind to a different import occurrence');
      }
    } : undefined;
    return { changedFiles: refusedOn(field, () => this.applyEditGroups(new Map([[file, edits]]), field, undefined, verify)) };
  }

  /**
   * Change one import's provider or root, selected by its address or written provider/name/file.
   * An empty or identical patch leaves the file revision intact. A changed name requires an
   * unused occurrence. A provider change preserves the full relative paths of bound references
   * and the recipients of unchanged relationship extensions. Refusals identify the selector,
   * patch or violating patch field, with source locations for reference and extension conflicts.
   */
  updateImport(selector: UpdateImportSelector, patch: ImportPatch): { changedFiles: string[] } {
    checkImportSelectorShape(selector);
    const checked = checkImportPatchShape(patch);
    const byAddress = selector.address !== undefined;
    const field = byAddress ? 'address' : 'name';
    const selected = this.boundProject;
    if (!selected) throw new InvalidWriteError(field, 'bind a workspace project before editing imports');
    const { declaration, item, entries } = this.selectImportOccurrence(selector, byAddress);
    const project = checked.project ?? declaration.project;
    const name = checked.name ?? item.name;
    const projectChanged = project !== declaration.project;
    const nameChanged = name !== item.name;
    if (!projectChanged && !nameChanged) return { changedFiles: [] };

    const provider = this.projectIndexes?.get(project);
    if (projectChanged && (!provider || project === selected.id ||
        !isSingleImport(importDeclarationText(project, 'x', declaration.form), project, 'x'))) {
      throw new InvalidWriteError('patch.project', 'select another loaded provider project that can be written as an import');
    }
    const refField = nameChanged ? 'patch.name' : 'patch.project';
    if (project === selected.id || !isDeclarableName(name) || !provider?.rootDeclaration(name)) {
      throw new InvalidWriteError(refField, `'${name}' is not a unique model root of '${project}'`);
    }
    const { file } = declaration;
    const doc = this.document(file);
    if (entries.some(entry => entry.item !== item && entry.declaration.file === file && entry.item.name === name)) {
      throw new InvalidWriteError(refField, `an import named '${name}' is already written in '${file}'`);
    }
    if (nameChanged && new DocumentReferenceResolver(doc.ast, this.workspace).localName(name)) {
      throw new InvalidWriteError('patch.name', `'${name}' is already a visible local name in '${file}'`);
    }
    const edits = updateImportEdits(doc, declaration, item, {
      ...(projectChanged && { project }), ...(nameChanged && { name }),
    }, field);
    const expected = `@${project}.${name}`;
    let replaced: ReferenceLocation | undefined;
    const verify: VerifyReferenceGeneration = (_snapshot, catalogue, documents) => {
      const items = readImportDeclarations(documents.get(file)!, file, selected.id)
        .flatMap(candidate => candidate.items).filter(candidate => candidate.name === name);
      const entry = items.length === 1 && catalogue.uniqueWithin(file, 'import-item', items[0]!.range);
      if (!entry || !entry.target || !('model' in entry.target) || entry.target.model !== expected) {
        throw new InvalidWriteError(refField, `the written import does not resolve to '${expected}'`);
      }
      replaced = entry;
    };
    const verification: ProjectEditVerification = {
      each: () => {},
      complete: () => {},
      selectedComparison: (documents, before, after, carry) => {
        if (!replaced) throw new Error('Internal error: import replacement was not verified');
        const violation = replacementReferenceViolation(before, after, carry, {
          selected: { file, range: item.range }, replaced,
          from: `@${declaration.project}.${item.name}`, to: expected, nameChanged,
        });
        if (violation) throw projectReferenceError(selected.id, refField, violation.entry, 'would change its binding');
        if (!nameChanged) {
          const block = extendApplicabilityViolation(before, after, documents, carry);
          if (block) {
            throw new InvalidWriteError('patch.project', 'would change the recipients of a relationship extension',
              [{ ...authoredRelationshipLocation(block), project: selected.id }]);
          }
        }
      },
    };
    return { changedFiles: refusedOn(field, () =>
      this.applyEditGroups(new Map([[file, edits]]), field, undefined, verify, undefined, undefined, verification)) };
  }

  private selectImportOccurrence(selector: RemoveImportSelector, byAddress: boolean) {
    const entries = this.listImports().flatMap(declaration => declaration.items.map(item => ({ declaration, item })));
    const matches = entries.filter(({ declaration, item }) => byAddress
      ? selector.address && matchesSourceAddress(selector.address, item.address)
      : declaration.project === selector.project && item.name === selector.name && (selector.file === undefined || declaration.file === selector.file));
    if (matches.length !== 1) {
      throw new InvalidWriteError(byAddress ? 'address' : 'name', 'the selector must identify one current import occurrence');
    }
    const { declaration, item } = matches[0]!;
    this.requireEditable(declaration.file, byAddress ? 'address' : 'file');
    return { declaration, item, entries };
  }

  // ---------------------------------------------------------------------------
  // Query API — delegates to per-file C4Query instances
  // ---------------------------------------------------------------------------

  /**
   * Look up a single element across all files by its FQN.
   * Returns null if not found.
   */
  getElement(fqn: string): ElementInfo | null {
    if (fqn.startsWith('@')) {
      const imported = this.importedElementIndex().get(fqn);
      if (!imported) return null;
      const element = imported.query.getElement(imported.origin.localFqn)!;
      const prefix = `@${imported.origin.project}.`;
      return {
        ...element,
        fqn,
        children: element.children.map(child => prefix + child),
        parentFqn: element.parentFqn && prefix + element.parentFqn,
        importedFrom: structuredClone({ ...imported.origin, range: element.sourceRange }),
      };
    }
    for (const query of this.queries.values()) {
      const el = query.getElement(fqn);
      if (el) return el;
    }
    return null;
  }

  /**
   * List elements across all files, optionally filtered by parent FQN and/or kind.
   */
  listElements(opts?: { parentFqn?: string; kind?: string }): ElementInfo[] {
    const results: ElementInfo[] = [];
    for (const query of this.queries.values()) {
      results.push(...query.listElements(opts));
    }
    for (const fqn of this.importedElementIndex().keys()) {
      const element = this.getElement(fqn)!;
      if (opts?.parentFqn !== undefined && opts.parentFqn !== element.parentFqn) continue;
      if (opts?.kind !== undefined && opts.kind !== element.kind) continue;
      results.push(element);
    }
    return results;
  }

  /**
   * Return all relationships across all files, optionally filtered.
   */
  getRelationships(opts?: { sourceFqn?: string; targetFqn?: string }): RelationshipInfo[] {
    const results: RelationshipInfo[] = [];
    for (const query of this.queries.values()) {
      results.push(...query.getRelationships(opts));
    }
    return results;
  }

  /**
   * Return the raw CST source text for an element.
   */
  getElementSource(fqn: string): string | null {
    if (fqn.startsWith('@')) {
      const imported = this.importedElementIndex().get(fqn);
      return imported?.query.getElementSource(imported.origin.localFqn) ?? null;
    }
    for (const query of this.queries.values()) {
      const src = query.getElementSource(fqn);
      if (src !== null) return src;
    }
    return null;
  }

  /**
   * The metadata source of one owner (lc4m-15.79 US-5): every
   * `metadata { … }` block of the owner's own body in source order, with its
   * 1-based number, file, range, whether LikeC4 reads it (only the first)
   * and its attributes in source order — key, 1-based occurrence among the
   * attributes with that key in the block, range, and the declared value
   * with its form when one is written (escapes decoded, whitespace not
   * normalized).  An attribute the parser recovered without a value has
   * neither and is counted.  `subjects` holds the effective metadata of each
   * construct the owner's blocks contribute to, ordered by file in LikeC4's
   * document order, then position (ИНВ-7).
   *
   * The owner is selected as its existing update selects it (ИНВ-10), without
   * that update's write checks: the read works on read-only files and on
   * files with syntax errors, and needs no `shared` consent.  An owner
   * without a metadata block, and an instance without its own, have no
   * blocks.  A refused read changes nothing (ИНВ-8).
   *
   * @param owner - An object with exactly one key, the construct's selector
   * @throws {MetadataOccurrenceError} `invalid-owner` on `owner` or
   *   `owner.<key>` for a malformed owner; `owner-not-found` on `owner.<key>`
   *   for an element without a local declaration
   * @throws {InvalidWriteError} the selector's own refusals, under
   *   `owner.<key>` (`owner.<key>.<field>` for an object selector)
   */
  getMetadataSource(owner: MetadataOwner): MetadataSourceInfo {
    checkMetadataOwnerShape(owner);
    const { file, body, subjects } = this.resolveMetadataOwner(owner, 'read');
    const text = this.document(file).fullText;
    const blocks = readMetadataSource(body.body).map(block => ({
      block: block.block,
      file,
      sourceRange: textRange(text, block.offset, block.end),
      read: block.read,
      attributes: block.attributes.map(attribute => ({
        key: attribute.key,
        occurrence: attribute.occurrence,
        sourceRange: textRange(text, attribute.offset, attribute.end),
        ...(attribute.written && {
          value: attribute.written.form === 'array' ? [...attribute.written.value] : attribute.written.value,
          form: attribute.written.form,
        }),
      })),
    }));
    return { subjects: this.metadataSubjects(subjects).map(({ entry }) => entry), blocks };
  }

  /**
   * Edit one metadata occurrence of an owner's own body (lc4m-15.79 US-6,
   * US-7, US-8), addressed by the 1-based block number and occurrence
   * `getMetadataSource` lists (ИНВ-5), and report the effective result (US-9).
   *
   * - `set` replaces the addressed occurrence, or every occurrence of the key
   *   in the block as one group at the first one's position.  `grouping`
   *   (default `preserve`) decides the written form: `preserve` keeps the
   *   attribute's form, `array` writes one array literal, `repeat` one
   *   attribute per value, consecutive.  Separators and trailing comments of
   *   the replaced attributes stay; equal text is a no-op.
   * - `remove` deletes the addressed occurrence, or every occurrence of the
   *   key in the block; their trailing comments stay and the block stays,
   *   even emptied.
   * - `insert` adds attributes of the key at the end of the block or before
   *   or after an addressed attribute, as the existing addition of a key
   *   lays them out.
   *
   * No block is created or removed, so the edit never changes which block
   * LikeC4 reads; an edit of a later block is allowed and reports unchanged
   * metadata.  Booleans stay bare and text stays text (ИНВ-6).  The owner is
   * selected and checked as its existing update selects and checks it
   * (ИНВ-10).  `subjects` gives each construct the owner's blocks contribute
   * to with its whole effective metadata before and after the edit, read as
   * the existing reads return it (ИНВ-7); the edit is never refused for its
   * effect on these values.  Validation runs in order — the shape of `owner`
   * and `edit`, the key and value, owner selection, the write checks, the
   * address, representability — and the first failure is reported; a
   * refusal changes nothing (ИНВ-8).
   *
   * @param owner - An object with exactly one key, the construct's selector
   * @param edit  - `{ action, block, key, occurrence?, value?, grouping?, position? }`
   * @throws {MetadataOccurrenceError} with its `reason` for the new refusals
   * @throws {InvalidWriteError} the selector's and the update's own refusals, under `owner.<key>`
   */
  editMetadataOccurrence(owner: MetadataOwner, edit: MetadataOccurrenceEdit): MetadataOccurrenceResult {
    checkMetadataOwnerShape(owner);
    checkOccurrenceEdit(edit);
    checkOccurrenceValue(edit);
    const { file, body, subjects } = this.resolveMetadataOwner(owner, 'write');
    const fullText = this.document(file).fullText;
    const blocks = readMetadataSource(body.body);
    const address = resolveOccurrenceAddress(fullText, file, blocks, edit);
    let edits: TextEdit[];
    if (edit.action === 'remove') {
      edits = removeOccurrenceEdits(fullText, blocks, address);
    } else {
      const form = checkRepresentable(address, edit);
      if (edit.action === 'set') {
        edits = setOccurrenceEdits(fullText, blocks, address, edit, form);
      } else {
        const block = metadataBlocks(body)[edit.block - 1]!.$cstNode as CstNodeLike;
        const fallback = lineIndentOf(fullText, (body.$cstNode as CstNodeLike).offset) + '    ';
        edits = insertOccurrenceEdits(fullText, blocks, address, edit, form, blockEntryLayout(fullText, block, address.block.attributes, fallback));
      }
    }
    const before = this.metadataSubjects(subjects);
    const sources = new Map([[file, this.sources.get(file)!]]);
    const changedFiles = edits.length === 0 ? [] : refusedOn('edit', () => this.applyEditGroups(new Map([[file, edits]]), 'owner'));
    return {
      changedFiles,
      block: edit.block,
      blockRead: address.block.read,
      subjects: this.subjectChanges(before, sources, new Map([[file, edits]])),
    };
  }

  /**
   * Return the specification of the whole project: the specification blocks
   * of every file merged, as LikeC4 does.  Names are listed in order of first
   * declaration (file order, then source order); a name declared more than
   * once — a duplicate LikeC4 reports — is listed once.
   *
   * `deploymentNodeKinds` is present only when at least one deployment node
   * kind is declared. Returns null when no file declares any kind, tag or
   * custom color.
   */
  getSpecification(): SpecificationInfo | null {
    const spec = this.workspace.getSpecification();
    return spec.elementKinds.length || spec.relationshipKinds.length || spec.deploymentNodeKinds?.length || spec.tags.length || spec.colors.length
      ? spec
      : null;
  }

  /**
   * Return the declaration of a deployment node kind (`deploymentNode <kind>`
   * in a `specification` block) and the defaults it writes, style included.
   * A kind declared more than once is taken as for an element kind: the
   * last declaration of the last file in LikeC4 document order.
   *
   * Tags and links are the values LikeC4 computes for the kind: tags of
   * every comma-separated group in LikeC4's order (the last group first),
   * without duplicates; link labels read as one line.  (The
   * `fromSpecification` of a node reports them as written.)
   *
   * Returns null when no specification declares the kind.
   */
  getDeploymentNodeKind(kind: string): DeploymentNodeKindDefaults | null {
    const spec = this.workspace.deploymentNodeKind(kind);
    if (!spec) return null;
    const { tags: _declaredTags, links: _declaredLinks, ...defaults } = structuredClone(spec.defaults);
    const { tags, links } = structuredClone(spec.contribution);
    return {
      ...defaults,
      ...(tags && { tags }),
      ...(links && { links }),
      ...(spec.style && { style: structuredClone(spec.style as ElementStyle) }),
    };
  }

  /**
   * Return the deployment node with deployment id `id` (parent id + `.` +
   * name, e.g. 'prod.eu.vm1'), with its effective values as LikeC4 computes
   * them and their provenance (see {@link DeploymentNodeInfo}).  Returns null
   * when no node has the id, or when LikeC4 leaves the node out of its model:
   * a node of a kind no specification declares, a node below one, or a node
   * declared in an `extend` block of a node that does not exist.  An id
   * declared more than once (a LikeC4 error) is reported from its first
   * declaration in LikeC4 document order.
   */
  getDeploymentNode(id: string): DeploymentNodeInfo | null {
    return this.deploymentQuery.node(id);
  }

  /**
   * List deployment nodes of every file, in LikeC4 document order (a parent
   * before its children), optionally filtered by kind (as written) and by
   * parent id (direct children only).  An id declared more than once is
   * listed once per declaration.
   */
  listDeploymentNodes(opts?: DeploymentNodeFilter): DeploymentNodeInfo[] {
    return this.deploymentQuery.listNodes(opts);
  }

  /**
   * Return the instance with deployment id `id` (its node's id + `.` + name,
   * e.g. 'prod.vm1.api'), with its effective values — its own, otherwise
   * those of its element — and their provenance (see
   * {@link DeploymentInstanceInfo}).  Returns null when no instance has the
   * id, or when its `instanceOf` target does not resolve (LikeC4 drops such
   * an instance).  An id declared more than once (a LikeC4 error) is
   * reported from its first declaration in LikeC4 document order.
   */
  getDeploymentInstance(id: string): DeploymentInstanceInfo | null {
    return this.deploymentQuery.instance(id);
  }

  /**
   * List instances of every file, in LikeC4 document order, optionally
   * filtered by the node that holds them (direct instances only) and by the
   * FQN of their element (as resolved, not as written).  An id declared more
   * than once is listed once per declaration.
   */
  listDeploymentInstances(opts?: DeploymentInstanceFilter): DeploymentInstanceInfo[] {
    return this.deploymentQuery.listInstances(opts);
  }

  /**
   * List the relationships of the deployment model of every file (not
   * those of the logical model, which {@link getRelationships} returns), in
   * LikeC4 document order, then source order.  Endpoints are deployment ids,
   * plus the element FQN when an endpoint steps into an instance's element
   * (`prod.db.replLog`).  A relationship whose endpoint does not resolve is
   * not listed, as LikeC4 drops it.
   *
   * @param opts.source - Only relationships from this node or instance; an
   *                      instance id also matches sources that step into its element
   * @param opts.target - Only relationships to this node or instance, as for `source`
   * @param opts.kind   - Only relationships of this kind
   */
  listDeploymentRelationships(opts?: DeploymentRelationshipFilter): DeploymentRelationshipInfo[] {
    return this.deploymentQuery.listRelationships(opts);
  }

  /**
   * List every view declaration of every file, in LikeC4 document order,
   * then source order, optionally filtered by type and by file (an exact
   * file name).  Values are the view's own (see {@link ViewInfo}): no
   * `extends` inheritance, no folder prefix in the title.  An unnamed
   * element view is listed with `id: null` and its `address`; a declaration without a body
   * with `inModel: false`; an id declared more than once (a LikeC4 error)
   * once per declaration.  Views LikeC4 generates (an `index` that is not
   * declared, implicit views) are not listed.  A rule item the parser
   * recovered without an operand (`include ->`) is reported at its position
   * (see {@link ViewPredicateItem}).
   */
  listViews(opts?: { type?: ViewType; file?: string }): ViewInfo[] {
    const resolver = this.viewResolver();
    return this.views
      .declarations()
      .filter((view) => (opts?.type === undefined || view.type === opts.type) && (opts?.file === undefined || view.file === opts.file))
      .map((view) => buildViewInfo(view, resolver, this.presentation));
  }

  /**
   * Return the view `id` selects (see {@link listViews} for its values): the
   * view declared with that id, or the unnamed element view at that address
   * `{ file, occurrence }` (P6, read mode).  Null for an unknown id, for the
   * id LikeC4 generates for an unnamed view and for an address whose file is
   * not loaded or whose occurrence is past the end.  An id declared more
   * than once is reported from its first declaration in LikeC4 document
   * order.  Incomplete rule items are reported as by {@link listViews}.
   *
   * @throws {InvalidWriteError} on `id`, `id.file` or `id.occurrence` for a
   *   malformed selector
   */
  getView(id: ViewSelector): ViewInfo | null {
    const view = selectView(this.views, id, this.viewSelection(), 'read');
    return view ? buildViewInfo(view, this.viewResolver(), this.presentation) : null;
  }

  /**
   * List the views LikeC4 generates for the selected project (the bound
   * project, or the files of a flat mutator), in the order of LikeC4's
   * parsed model: the `index` LikeC4 adds when no authored `index` survives
   * its parsing, and the implicit views of the elements when the project's
   * `implicitViews` setting is `true` (a flat mutator has no project
   * configuration: the default, `false`).  Authored views are never listed;
   * see {@link listViews}.
   *
   * The model is LikeC4's own, built from the sources as they are when the
   * method is called: edits made while it is pending do not change the
   * result.  Errors in the sources do not fail it.  A project with no source
   * files lists nothing.
   *
   * @throws {GeneratedViewsUnavailableError} (the promise rejects) when
   *   LikeC4 cannot build the model of the project
   */
  listComputedViews(): Promise<ComputedViewInfo[]> {
    // Copied before the first await: the read sees the sources of this call.
    return readGeneratedViews(this.serialize(), this.generatedViewsProject());
  }

  /**
   * The view LikeC4 generates for the selected project with this id (see
   * {@link listComputedViews}), or `null` when no generated view has it,
   * including the id of an authored view.
   *
   * @throws {GeneratedViewsUnavailableError} (the promise rejects) when
   *   LikeC4 cannot build the model of the project
   */
  async getComputedView(id: string): Promise<ComputedViewInfo | null> {
    const views = await this.listComputedViews();
    return views.find(view => view.id === id) ?? null;
  }

  /**
   * Remove one top-level block, its contents and its own comments. The file
   * stays loaded. Later blocks of this type in this file shift down by one.
   * No external use is cascaded, including imports, extensions, specification
   * uses and references through deployment instances.
   *
   * @throws {ReferencedRemovalError} on `block` for external or unprovable dependencies
   * @throws {InvalidWriteError} on `type` or the address for an invalid selector,
   * or on `block` if a survivor changes binding or the result has syntax errors
   */
  removeBlock(type: BlockType, block: BlockAddress): { changedFiles: string[] } {
    blockTypeShape(type);
    const { file, index, node, document } = blockAt<ViewAstNode>(type, block, this.documents, this.editableScope());
    const range = node.$cstNode;
    if (!range) throw new InvalidWriteError('block', 'the selected block has no source range');
    const { edits, owned } = ownedRemovalEdits(document.fullText, [range]);
    const groups = new Map([[file, edits]]);
    const empty = !Object.entries(node).some(([key, value]) => !key.startsWith('$') &&
      (Array.isArray(value) ? value.length > 0 : value !== null && typeof value === 'object'));
    if (empty && !document.errors.some(error => error.offset >= range.offset && error.offset <= range.end)) {
      return { changedFiles: refusedOn('block', () => this.applyEditGroups(groups, 'block', undefined, 'syntaxOnly')) };
    }
    const subject = `${type} block ${file}#${index}`;
    const references = this.blockRemovalReferences(type, { file, range: owned[0]! }, node, edits);
    if (references.length) {
      const places = references.map(ref => {
        const project = ref.project ? `[${ref.project}] ` : '';
        const context = ref.view ? ` (view ${ref.view})` : ref.global ? ` (${ref.global.type} ${ref.global.name})`
          : ref.viewsBlock ? ` (views ${ref.viewsBlock.file}#${ref.viewsBlock.index})` : '';
        return `${project}${ref.role} at ${ref.file}:${ref.line}:${ref.column}${context}`;
      });
      throw new ReferencedRemovalError('block', `${subject} cannot be removed while its content is used: ${places.join('; ')}`, references);
    }
    const verify = this.strictReferenceCheck({ field: 'block', action: 'removing', subject }, new Set([node]));
    return { changedFiles: refusedOn('block', () => this.applyEditGroups(groups, 'block', undefined, verify)) };
  }

  private additionPlacement(type: 'specification' | 'global', file?: string, block?: BlockAddress): BlockPlacement {
    if (block === undefined) return chooseBlockPlacement(type, this.editableDocuments(), file);
    const resolved = checkPlacementAddress(type, block, { file }, this.documents, this.editableScope());
    if (type === 'specification') this.checkDestinationSyntax(resolved.file, file !== undefined);
    return addressedPlacement(type, resolved);
  }

  /** A recovered AST can name a block whose closing brace is missing. Check
   * after validating the content and selectors, before planning body edits. */
  private checkDestinationSyntax(file: string, fileGiven: boolean): void {
    const doc = this.document(file);
    const errors = this.fileErrors(file, doc.fullText, doc);
    if (errors.length) throw new InvalidWriteError(fileGiven ? 'file' : 'block', errors.join('\n'));
  }

  private editableScope() {
    return this.editableFiles && { files: this.editableFiles, project: this.boundProject?.id };
  }

  private blockRemovalReferences(type: BlockType, cut: ReferenceLocation, node: ViewAstNode, edits: readonly TextEdit[]): RemovalReference[] {
    const inside = (site: ReferenceLocation) => site.file === cut.file && isWithin(site.range, cut.range);
    const contains = (decl: { file?: string; node: TopLevelBlockNode }) =>
      decl.file === cut.file && !!decl.node.$cstNode && isWithin(decl.node.$cstNode, cut.range);
    const elements = new Set<string>();
    forEachElementDeclaration(this.document(cut.file).ast, (element, fqn) => {
      if (element.$cstNode && isWithin(element.$cstNode, cut.range)) elements.add(fqn);
    });
    const deployments = new Set(this.deployments.ids().filter(id => this.deployments.declarations(id).some(contains)));
    const views = new Set(this.views.declarations().filter(contains).flatMap(view => view.id ? [view.id] : []));
    const globals = this.globals.definitions().filter(contains);
    const spec = type === 'specification' ? blockSpecificationNames(node) : [];
    const specNames = new Set(spec.map(d => d.name));
    const names = new Set([...specNames, ...views, ...globals.map(d => d.name),
      ...[...elements, ...deployments].map(id => id.slice(id.lastIndexOf('.') + 1))]);
    const found = new Map<string, RemovalReference>();
    const selected = this.boundProject?.id;
    const projects = this.projectInventory ?? [{ id: undefined, files: [...this.documents.keys()] }];
    for (const { id, files } of projects) {
      const documents = new Map(files.map(file => [file, this.documents.get(file) ?? this.providerDocuments.get(file)!]));
      const local = id === selected;
      const generation = local
        ? { catalogue: this.referenceCatalogue(), views: this.views, workspace: this.workspace }
        : planGeneration(documents, this.projectIndexes!.get(id!), id);
      const { catalogue, workspace } = generation;
      const includesCut = documents.has(cut.file);
      const localSpec = includesCut ? spec : [];
      const sources = [...documents].map(([file, parsed]) => ({ file, parsed }));
      const definitions = local ? this.globals : new GlobalsIndex(sources.map(({ file, parsed }) => ({ file, ast: parsed.ast })), workspace.fileKey);
      const add = (ref: RemovalReference, end?: number) => {
        const position = [id, ref.file, ref.line, ref.column, end, ref.role];
        found.set(JSON.stringify(position), local ? ref : { ...ref, project: id });
      };
      const place = (file: string, offset: number, role: RemovalReference['role'], end?: number) => {
        if (file === cut.file && offset >= cut.range.offset && offset < cut.range.end) return;
        add({ ...this.position(file, offset), role, cascadable: false,
          ...this.viewAt(file, offset, generation.views), ...this.globalAt(file, offset, definitions) }, end);
      };

      for (const entry of catalogue.entries()) {
        if (inside(entry) || entry.role === 'import-item' || entry.node.$type === 'Imported') continue;
        const binding = catalogue.physicalBinding(entry, true);
        if (binding ? !binding.some(inside) : !this.possibleBlockTarget(entry, catalogue, includesCut, elements, deployments, views, globals)) continue;
        add(this.removalReference(entry, false, generation.views), entry.end);
      }
      if (localSpec.length) {
        const uses = kindPlaces(sources, generation.views).filter(p => localSpec.some(d => p.name === d.name &&
          (d.type === 'tag' ? p.kindType === 'tag' : d.type !== 'color' && namesKindOf(p, d.type))));
        for (const site of this.kindUseSites(uses, generation.views, definitions)) {
          if (site.reference.file !== cut.file || site.offset < cut.range.offset || site.offset >= cut.range.end) add(site.reference);
        }
      }
      for (const { file, parsed } of sources) {
        for (const error of parsed.errors) {
          const { line, column } = hasPosition(error.line) && hasPosition(error.column) ? error : endOfFile(parsed.fullText);
          add({ file, line, column, role: 'syntax-diagnostic', cascadable: false });
        }
        if (!parsed.errors.length && checkBraceBalance(parsed.fullText) !== null) {
          add({ file, ...endOfFile(parsed.fullText), role: 'syntax-diagnostic', cascadable: false });
        }
        for (const { type, name } of localSpec) {
          if (type !== 'color') continue;
          for (const use of customColorReferences(parsed.ast, name)) {
            place(file, use.offset, use.icon ? 'icon-color-reference' : 'color-reference');
          }
        }
        for (const declaration of readImportDeclarations(parsed, file, id ?? 'default', undefined, this.projectIndexes)) {
          for (const item of declaration.items) {
            if (type === 'model' && id === undefined && names.has(item.name)) {
              // Flat imports have no provider map. Match the local name of
              // every removed element, as removeElement does for imports.
              place(file, item.range.offset, 'global-or-import', item.range.end);
            } else if (specNames.has(item.name) || (!local && declaration.project === selected && elements.has(item.name))) {
              place(file, item.range.offset, 'import-item', item.range.end);
            }
          }
        }
      }
      if (names.size) {
        const inventory = unmodelledInventory(sources, generation.views, id !== undefined);
        for (const hit of affectedNameHits(inventory, names, 'element')) {
          if (hit.place !== 'unrecovered') continue;
          const offset = hit.segments[0]!.offset;
          const tag = documents.get(hit.file)!.fullText[offset - 1] === '#';
          place(hit.file, tag ? offset - 1 : offset, 'unrecovered');
        }
      }
      if (type === 'model' && includesCut) {
        for (const ref of this.blockExtensionReferences(cut, elements, edits, workspace, documents, id)) add(ref);
      }
    }
    const order = mergeOrder([...this.documents, ...this.providerDocuments].map(([file, doc]) => ({ file, ast: doc.ast })), this.workspace.fileKey);
    const rank = new Map(order.map(({ file }, index) => [file, index]));
    return [...found.values()].sort((a, b) => rank.get(a.file)! - rank.get(b.file)! || a.line - b.line || a.column - b.column);
  }

  /** Missing physical evidence is relevant only for a declaration the cut could remove.
   * An unresolved short element name can acquire a target and is checked on the staged sources. */
  private possibleBlockTarget(
    entry: CatalogueEntry, catalogue: ReferenceCatalogue, includesCut: boolean, elements: ReadonlySet<string>,
    deployments: ReadonlySet<string>, views: ReadonlySet<string>, globals: ReturnType<GlobalsIndex['definitions']>,
  ): boolean {
    const target = entry.target;
    if (!target) {
      if (!includesCut || catalogue.physicalTarget(entry).kind !== 'ambiguous') return false;
      if (entry.role === 'view-extends' || entry.role === 'navigate-to') return views.has(entry.text);
      return (elements.has(entry.text) && !this.workspace.declarationName(entry.text)) ||
        (deployments.has(entry.text) && this.deployments.declarations(entry.text).length > 1);
    }
    if ('view' in target) return includesCut && views.has(target.view);
    if ('global' in target) return includesCut && globals.some(d =>
      d.name === target.global.name && GLOBAL_NAMESPACE[d.type] === target.global.namespace);
    if ('deployment' in target && includesCut && [...deployments].some(id => isSameOrDescendant(target.deployment, id))) return true;
    const fqn = 'model' in target ? target.model : target.element;
    if (!fqn) return false;
    const imported = splitImportedFqn(fqn);
    return imported ? imported.project === this.boundProject?.id && elements.has(imported.localFqn) : includesCut && elements.has(fqn);
  }

  private blockExtensionReferences(
    cut: ReferenceLocation, owned: ReadonlySet<string>, edits: readonly TextEdit[], workspace: WorkspaceIndex,
    documents: ReadonlyMap<string, ParsedDocument>, project: string | undefined,
  ): RemovalReference[] {
    const { file, range } = cut;
    const before = this.authoredRelationshipIndex(workspace, documents);
    const affected = before.extensionsAffectedByRemoval(file, range, owned);
    if (!affected.length) return [];
    const source = documents.get(file)!.fullText;
    const carry = carryLocations(new Map([[file, copiedFileRanges(source, edits)]]), true);
    const staged = new Map(this.documents).set(file, this.parser.parse(applyEdits(source, [...edits])));
    const selected = new WorkspaceIndex([...staged].map(([file, doc]) => ({ file, ast: doc.ast })), undefined, this.workspace.fileKey);
    const next = project === undefined ? selected : this.buildProjectIndexes(staged, selected)!.get(project)!;
    const after = this.authoredRelationshipIndex(next, new Map(documents).set(file, staged.get(file)!));
    const refs: RemovalReference[] = [];
    for (const block of affected) {
      const old = before.recipients(block.file, block.node);
      const cst = block.node.$cstNode;
      const site = cst && carry({ file: block.file, range: cst });
      const survivor = site && after.extensionAt(site.file, site.range);
      const current = survivor && after.recipients(survivor.file, survivor.node);
      const { line, column } = authoredRelationshipLocation(block);
      const at = { file: block.file, line, column, cascadable: false };
      if (!old.complete || !current?.complete) {
        refs.push({ ...at, role: 'unprovable-extend-match' });
      } else if (old.members.length && !current.members.length) {
        refs.push({ ...at, role: 'extend-receiver' });
      }
    }
    return refs;
  }

  private generatedViewsProject(): GeneratedViewsProject | undefined {
    return this.boundProject && this.projectInventory ? { projects: this.projectInventory, project: this.boundProject.id } : undefined;
  }

  /**
   * List top-level blocks in LikeC4 document order, then source order,
   * including empty blocks and shared files. Each index counts only blocks
   * of its type in its file. A views block includes its nonblank folder.
   *
   * @param opts.type - Only blocks of this type
   * @param opts.file - Only blocks of this loaded file (exact name)
   * @throws {InvalidWriteError} on `type` for an unknown block type
   */
  listBlocks(opts?: { type?: BlockType; file?: string }): BlockInfo[] {
    if (opts?.type !== undefined) blockTypeShape(opts.type, 'type');
    const types = opts?.type === undefined ? BLOCK_TYPES : [opts.type];
    return this.views.documents.flatMap(({ file }) => {
      if (file === undefined || (opts?.file !== undefined && opts.file !== file)) return [];
      const doc = this.document(file);
      return types.flatMap(type => topLevelBlocks<TopLevelBlockNode & { folder?: string }>(doc, type).map((node, index) => {
        const folder = type === 'views' ? viewsFolder(node.folder) : undefined;
        return { type, file, index, sourceRange: toSourceRange(node.$cstNode), ...(folder !== undefined && { folder }) };
      })).sort((a, b) => a.sourceRange.offset - b.sourceRange.offset);
    });
  }

  /**
   * Append an empty block to an editable file and return its address for
   * subsequent writes. Also available as CLI `add-block` and batch `addBlock`.
   * @throws {InvalidWriteError} on `type` for an unknown type, `file` for an
   * unloaded, read-only or invalid file, or `folder` for a multiline folder
   * or a folder on a block other than views.
   */
  addBlock(type: BlockType, file: string, opts: { folder?: string } = {}): { changedFiles: string[]; block: BlockAddress } {
    blockTypeShape(type);
    checkFile(file, this.documents.keys());
    this.requireEditable(file);
    if (opts.folder !== undefined && type !== 'views') throw new InvalidWriteError('folder', 'only a views block can have a folder');
    if (opts.folder !== undefined && typeof opts.folder !== 'string') throw new InvalidWriteError('folder', 'expected a folder string');
    checkViewsFolder(opts.folder);
    const doc = this.document(file);
    const index = topLevelBlocks(doc, type).length;
    const changedFiles = refusedOn('file', () => {
      this.checkEditedDocument(file, doc.fullText, doc);
      return this.applyEditGroups(new Map([[file, [emptyBlockEdit(type, doc, opts.folder)]]]), 'file');
    });
    return { changedFiles, block: { file, index } };
  }

  /**
   * List the `views` blocks of every file, in LikeC4 document order, then
   * source order: each with its file and `index` among the blocks of that
   * file (its address), its folder as LikeC4 reads it (absent when none or
   * blank), its shared styles (`style`, `global style`) as rules with paths
   * `[i]`, and the ids of the views it declares.  Shared styles are not
   * rules of the views: LikeC4 applies them before the own rules of each
   * element and dynamic view of the block, and not to its deployment views.
   *
   * @param opts.file - Only the blocks of this loaded file (exact file name)
   */
  listViewsBlocks(opts?: { file?: string }): ViewsBlockInfo[] {
    const resolver = this.viewResolver();
    return this.views
      .blocks()
      .filter((block) => opts?.file === undefined || block.file === opts.file)
      .map((block) => buildViewsBlockInfo(block, resolver));
  }

  /**
   * Return the definitions of every `global { }` block: predicate groups,
   * dynamic predicate groups, global styles and style groups, each list in
   * LikeC4 document order, then source order.  Each definition has its name,
   * file, source range and `declarationCount` (more than one: a LikeC4
   * `Duplicate …` error in its namespace — predicate groups of both kinds
   * share one, global styles and style groups another); predicate groups
   * their predicates and style groups their `style` rules as view rules
   * with paths `[i]`, a global style its targets, style fields and notation.
   * Every definition is reported as written, those LikeC4 drops (repeated or
   * empty) included.  References inside resolve as LikeC4 scopes
   * `global { }`: an element, then a deployment node, then an instance.
   * Incomplete items of both kinds of predicate group are reported as by
   * {@link listViews}.
   */
  getGlobals(): GlobalsInfo {
    return buildGlobalsInfo(this.globals, this.viewResolver());
  }

  // ---------------------------------------------------------------------------
  // Mutation API
  // ---------------------------------------------------------------------------

  /**
   * Add a new element as a child of `parentFqn`, or at model level when
   * `parentFqn` is null/empty.
   *
   * A child goes at the end of its parent's body; a parent without a body
   * is given one right after its declaration, which keeps its form and
   * inline strings (D64).  A model-level element goes into `opts.file` when
   * given — its first `model` block, else a new `model` block at its end —
   * otherwise into the default file (FR-021, D62): the first file, in
   * LikeC4's document order, with a `model` block — at the end of its first
   * `model` block — else a new `model` block at the end of the first file.
   * `opts.file` must be a loaded file (exact name, D63) and is rejected
   * together with a parent, whose file is the one written (`InvalidWriteError`
   * on `file`, nothing changed).
   *
   * A faulty link is rejected before anything changes, with an
   * `InvalidWriteError` on `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string).
   *
   * The file is automatically reparsed after the edit.
   *
   * The write is rejected with an `InvalidWriteError` on `name`, with no
   * file changed, when the new element would change what an existing
   * reference links to, including an endpoint in a recovered dynamic
   * step. An import or text the parser could not recover also blocks the
   * new name as a bare identifier or the leading segment of a dotted
   * name (FR-004, D107).
   *
   * @param parentFqn - FQN of the parent element, or '' / null for model level
   * @param opts      - Properties for the new element
   * An optional `block` (CLI `--block`, batch `block`) selects a top-level model
   * block and its scope. A parent, extension or conflicting file fails on `block`.
   * Address errors name the offending field. Destination failures use a supplied
   * `file`, otherwise `block`. Moving to the current top-level block changes no files.
   */
  addElement(parentFqn: string | null, opts: AddElementOpts): string {
    const placementField = elementPlacementField(readElementTextPlacement(opts.textPlacement, false));
    checkElementName(opts.name);
    checkKind(opts.kind, 'element', this.workspace);
    checkTags(opts.tags, this.workspace);
    checkLinks(opts.links);
    checkStyle(opts.style, 'element', this.workspace);
    checkBodyIcon(opts.bodyIcon, this.workspace);
    checkMetadata(opts.metadata);
    const addressed = opts.block === undefined ? undefined : checkPlacementAddress('model', opts.block,
      { file: opts.file, nested: !!parentFqn || opts.extend !== undefined }, this.documents, this.editableScope());
    const selected = opts.extend === undefined ? undefined : this.logicalExtendPlacement(parentFqn, opts);
    if (parentFqn && opts.file !== undefined) {
      throw new InvalidWriteError('file', `'file' is accepted for a model-level element only; a child goes into the file of its parent '${parentFqn}'`);
    }
    // A root element goes to `file`, else to the default file (FR-021, D62).
    const placement = parentFqn ? undefined : addressed ? addressedPlacement('model', addressed)
      : chooseBlockPlacement('model', this.editableDocuments(), opts.file);
    const filename = selected?.address.file ?? (placement ? placement.file : this.findFileContaining(parentFqn!));
    if (!filename) {
      if (this.boundProject) throw new InvalidWriteError('parent', `no editable declaration for '${parentFqn}' in this project`);
      throw new Error(`Parent element '${parentFqn}' not found in any file`);
    }
    if (parentFqn && !selected) this.requireEditable(filename, 'parent');

    const fqn = parentFqn ? `${parentFqn}.${opts.name}` : opts.name;
    if (this.workspace.has(fqn)) {
      // LikeC4 reports `Duplicate element name` for two declarations of one
      // FQN anywhere in the project (`checkElement`, `FqnIndex.byFqn`).
      throw new InvalidWriteError(
        'name',
        `an element '${fqn}' is already declared${parentFqn ? ` in '${parentFqn}'` : ' at the model root'} (in a loaded file)`,
      );
    }
    this.rejectCapturedName(opts.name, 'element', 'name', `an element named '${opts.name}'`);

    const doc = this.documents.get(filename);
    if (!doc) throw new Error(`Internal error: document for '${filename}' not found in cache`);
    if (selected) {
      const edit = addElementInBodyEdit(doc, selected.inserts, opts);
      this.applyAuthoredExtendEdits(
        new Map([[filename, [edit]]]), 'name',
        this.verifyLogicalExtendChild(parentFqn!, selected.address, fqn, 'name'),
      );
      return fqn;
    }
    if (addressed) this.checkDestinationSyntax(filename, opts.file !== undefined);
    const edit = addElementEdit(doc, parentFqn, opts, placement);
    const before = this.referenceSnapshot();
    const snapshot = this.snapshot();
    try {
      const write = () => this.applyEdit(filename, edit, 'name');
      if (addressed) refusedOn(destinationField(true, opts.file !== undefined, 'name'), write);
      else if (placementField) refusedOn(placementField, write);
      else write();
      this.rejectChangedReferences(before, new Map([[filename, insertedRanges(doc.fullText, [edit])]]), fqn);
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
    return fqn;
  }

  private logicalExtendPlacement(parent: string | null, options: { file?: string; extend?: ExtendAddress }) {
    checkLogicalExtendPlacement(options.extend, parent, options.file);
    return selectAuthoredElementExtend(this.workspace, this.documents, this.editableFiles, parent!, options.extend, 'parent', 'extend');
  }

  private verifyLogicalExtendChild(owner: string, address: AuthoredExtendAddress, fqn: string, field: string): VerifyReferenceGeneration {
    return (_snapshot, _catalogue, documents) => {
      const doc = documents.get(address.file);
      const workspace = new WorkspaceIndex([...documents].map(([file, parsed]) => ({ file, ast: parsed.ast })));
      const extension = extendOccurrences(workspace.extendBlocks(owner))
        .find(candidate => candidate.address?.file === address.file && candidate.address.occurrence === address.occurrence);
      const body = extension?.block.node.body;
      const written = doc && buildFqnIndex(doc.ast).get(fqn)?.node;
      if (!body || written?.$container !== body || workspace.declarationName(fqn)?.file !== address.file) {
        throw new InvalidWriteError(field, 'the staged element could not be identified in the selected authored extension');
      }
    };
  }

  /**
   * Update properties on an existing element.
   *
   * Semantics apply to the element's effective values — the declaration
   * merged with every `extend` block of the element (see
   * {@link ElementInfo}):
   *  - `title`, `summary`, `description`, `technology`: REPLACE.
   *  - `tags`: REPLACE.  Empty array clears all tags.
   *  - `links`: REPLACE.  Empty array clears all links.
   *  - `style` merges the supplied fields into the style block. `style.icon`
   *    sets the style block's `icon`.
   *  - `bodyIcon` sets the element's body-level `icon`. Pass `bodyIcon: null`
   *    to clear it. LikeC4 gives the body-level icon precedence.
   *  - `metadata`: MERGE with `null`-deletion.  Map a key to `null` to delete
   *    it; map to a string or string[] to upsert.  Keys absent from the
   *    patch are preserved verbatim (including their original array
   *    formatting).
   *
   * New values are written into the element's declaration.  When the patch
   * sets `tags` or `links`, those are removed from every `extend X { ... }`
   * block whose X is exactly this element, in every loaded file; every
   * metadata key of the patch (upserted or deleted) is removed from those
   * blocks too.  Anything else in the blocks — other keys, nested elements
   * and relationships, comments — is kept, and a block that ends up empty
   * stays in place.
   *
   * The defaults of the element's kind (see
   * {@link ElementInfo.fromSpecification}) are never edited: the
   * specification stays as it is and the effective value afterwards follows
   * LikeC4's rules — `tags: T` reads as the kind tags then `T` (`[]` leaves
   * the kind tags); `links: []` brings back the kind links; an empty `title`
   * reads as the kind title, else the element name; a `summary` or
   * `description` written as `''` in the body reads as `''`.
   *
   * Because an `extend` block may hide in a file that does not parse, a
   * `tags`, `links` or `metadata` update is rejected — before anything is
   * changed — while any loaded file has syntax errors (as reported by
   * {@link validate}).  A faulty link is rejected before anything changes,
   * the `extend` blocks of other files included, with an `InvalidWriteError`
   * on `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string).
   *
   * The operation is atomic in memory: when any step fails, every file is
   * restored and the error is rethrown.
   *
   * @param fqn   - FQN of the element to update
   * @param props - Properties to change (undefined = keep existing)
   * @returns The files that changed.
   */
  updateElement(fqn: string, props: UpdateElementPatch): UpdateElementResult {
    const { kind, declarationForm } = props;
    const unsetField = declarationUnsetField(props);
    const placements = readElementTextPlacement(props.textPlacement, true);
    const placementField = elementPlacementField(placements);
    const strict = kind !== undefined || declarationForm !== undefined || unsetField !== undefined || placementField !== undefined;
    checkDeclarationUpdateForm(declarationForm);
    if (kind !== undefined) checkKind(kind, 'element', undefined);
    if (strict) {
      checkDeclarationPatchFields(props, 'logical element', ['kind', 'declarationForm', 'textPlacement', 'bodyIcon']);
      checkDeclarationTextInputs(props, placements);
    }
    checkMetadata(props.metadata, true);
    checkTags(props.tags, this.workspace);
    checkLinks(props.links);
    checkDeclarationStylePatch(props.style, 'element', this.workspace);
    if (props.bodyIcon !== null) checkBodyIcon(props.bodyIcon, this.workspace);
    const authored = strict ? this.uniqueAuthoredElement(fqn) : undefined;
    const filename = authored?.file ?? this.findFileContaining(fqn);
    if (!filename) {
      if (this.boundProject) throw new InvalidWriteError('fqn', `no editable declaration for '${fqn}' in this project`);
      throw new Error(`Element '${fqn}' not found in any file`);
    }
    this.requireEditable(filename, 'fqn');
    let kindEdit: TextEdit | undefined;
    if (kind !== undefined && authored) {
      const [declaration, ...others] = this.specificationDeclarations('element', kind);
      if (!declaration || others.length > 0) {
        throw new InvalidWriteError('kind', `'${kind}' must identify one declared logical element kind in the selected scope`);
      }
      checkKind(kind, 'element', this.workspace);
      kindEdit = elementKindEdit(authored.node, kind);
    }

    const clearing = {
      tags: props.tags !== undefined,
      links: props.links !== undefined,
      metadataKeys: props.metadata ? Object.keys(props.metadata) : [],
    };
    const crossFile = clearing.tags || clearing.links || clearing.metadataKeys.length > 0;
    if (crossFile) this.rejectWhileSyntaxErrors(`tags, links or metadata of '${fqn}'`);

    // Every edit is computed against the current documents before any file
    // changes, then applied as one group per file.
    const editsByFile = new Map<string, TextEdit[]>();
    const addEdits = (file: string, edits: TextEdit[]): void => addEditGroup(editsByFile, file, edits);
    const document = this.document(filename);
    addEdits(filename, updateElementEdit(document, fqn, props, placements));
    const header = authored && declarationHeaderEdit(authored.node, document.fullText, declarationForm, kindEdit);
    if (header) addEdits(filename, [header]);
    if (crossFile) {
      for (const block of this.workspace.extendBlocks(fqn)) {
        // The mutator indexes every document under its file name.
        const { file, node } = block;
        if (file === undefined) throw new Error(`Internal error: extend block of '${fqn}' has no file name`);
        addEdits(file, clearExtendContributionsEdits(this.document(file), node, clearing));
      }
    }

    if (!authored) return { changedFiles: this.applyEditGroups(editsByFile) };
    const selection: DeclarationReferenceCheck = {
      receiver: 'model', id: fqn, file: filename, range: authored.node.$cstNode,
      enclosingExtend: authored.enclosingExtend,
      field: kindEdit ? 'kind' : placementField ?? (header ? 'declarationForm' : unsetField ?? (declarationForm === undefined ? 'kind' : 'declarationForm')),
      replaced: kindEdit && [{ file: filename, range: kindEdit }],
    };
    const verify: VerifyReferenceGeneration | undefined = kind === undefined ? undefined : (_snapshot, _catalogue, documents) => {
      const written = buildFqnIndex(documents.get(filename)!.ast).get(fqn)?.node.kind?.$refText;
      if (written !== kind) throw new InvalidWriteError('kind', 'the edited declaration does not name the requested kind');
    };
    return { changedFiles: this.applyAuthoredDeclarationUpdate(editsByFile, selection, verify) };
  }

  private uniqueAuthoredElement(fqn: string): {
    file: string; node: Parameters<typeof elementKindEdit>[0]; enclosingExtend?: TextRange;
  } {
    const declarations: Array<{ file: string; node: Parameters<typeof elementKindEdit>[0] }> = [];
    for (const [file, document] of this.documents) {
      forEachElementDeclaration(document.ast, (node, id) => {
        if (id === fqn) declarations.push({ file, node });
      });
    }
    if (declarations.length !== 1) {
      throw new InvalidWriteError('fqn', `'${fqn}' must identify one authored logical element in the selected scope`);
    }
    const declaration = declarations[0]!;
    let parent = (declaration.node as ViewAstNode).$container;
    while (parent && parent.$type !== 'ExtendElement') parent = parent.$container;
    if (!parent) return declaration;
    const catalogue = this.referenceCatalogue();
    const site = catalogue.entries().find(entry => entry.file === declaration.file && entry.node === parent['element']);
    if (!site || !catalogue.physicalBinding(site)) {
      throw new InvalidWriteError('fqn', `the enclosing extension of '${fqn}' has no provable parent binding`);
    }
    return { ...declaration, enclosingExtend: site.range };
  }

  /**
   * Remove an element (and its entire body) from the model, together with
   * what it owns, and — by the reference policy of FR-001 (lc4m-15.30 US-1)
   * — reject or cascade the other references into its subtree.
   *
   * **Owned constructs** are removed in both modes (D57): the relationships
   * whose source or target is the element or a descendant, in any loaded
   * file, and those declared inside its body or a removed `extend` block;
   * every `extend X { ... }` block whose X is in the subtree (the subtree
   * includes children declared in such blocks); `extend a -> b { ... }`
   * blocks with an endpoint in the subtree and blocks that applied only to
   * removed relationships.  They are listed in `removedRelationships` (the
   * relationships) or not at all (the blocks).
   *
   * **Other references into the subtree** reject the removal by default
   * ({@link ReferencedRemovalError} on `fqn`, listing every reference with
   * its position, role, enclosing view and whether `cascade` would remove
   * it).  With `cascade: true`:
   *  - an include / exclude item, a dynamic `include` item, a style or
   *    `rank` target (in a view or the `views` block) is removed with its
   *    `with { … }` and `where`; a rule, `group`, style or `rank` rule it
   *    empties goes with it (D55);
   *  - a recovered dynamic step or chain naming the subtree is removed as
   *    a whole statement. The cascade cleans up newly empty flow parts
   *    and blocks under the dynamic flow removal rules;
   *  - an instance whose `instanceOf` is in the subtree is removed as
   *    `removeDeploymentInstance` would remove it, with its deployment
   *    relationships and, cascaded the same way, its deployment-view items;
   *  - a deployment relationship whose endpoint steps through an instance
   *    into the subtree is removed.
   * The removed references are listed in `cascaded`, the deployment
   * relationships the closure removed in `removedDeploymentRelationships`.
   *
   * **Rejected in both modes**: a view `of` in the subtree (D56; the views
   * that extend such a view are listed with it), a reference in an import
   * (D61), or a subtree name written in an import or in text the parser
   * could not recover as a whole identifier or any dotted segment (FR-004,
   * D92). With `cascade`, a view cannot lose its last contributing content
   * (D77), and an affected flow cannot lose contribution while retaining
   * written statements that LikeC4 would discard. An include rule, a
   * reference to a nonempty global predicate group or an effectively
   * contributing step can keep a view's own content.
   *
   * The removal is rejected as well when it would change what a surviving
   * reference links to.  The operation is atomic: on any rejection or
   * failure no file is changed.
   *
   * @param fqn     - FQN of the element to remove
   * @param options - `cascade`: remove the referencing constructs (FR-001)
   * @returns The relationships that were removed and, with `cascade`, the
   *   references the cascade removed.
   * @throws {ReferencedRemovalError} on `fqn` for a removal the references
   *   reject
   * @throws {InvalidWriteError} on `fqn` when `fqn` is not a declared
   *   element, or when an edit would leave a file that does not parse (D104)
   */
  removeElement(fqn: string, options: RemoveOptions = {}): RemoveElementResult {
    const filename = typeof fqn === 'string' ? this.findFileContaining(fqn) : null;
    if (!filename) throw new InvalidWriteError('fqn', `${JSON.stringify(fqn)} is not an element declared in the loaded files`);
    this.requireEditable(filename, 'fqn');
    const cascade = options.cascade === true;
    const policy = this.elementRemovalPolicy(fqn, filename, cascade);

    const isDependent = (r: { sourceFqn: string; targetFqn: string }): boolean =>
      isSameOrDescendant(r.sourceFqn, fqn) || isSameOrDescendant(r.targetFqn, fqn);

    // Report every relationship that is about to disappear, in file order.
    const removedRelationships: RemoveElementResult['removedRelationships'] = [];
    for (const [file, query] of this.queries) {
      const ranges = this.removedRanges(fqn, filename, file);
      for (const r of query.getRelationships()) {
        if (isDependent(r) || ranges.some((range) => isWithin(r.sourceRange, range))) {
          removedRelationships.push({ source: r.sourceFqn, target: r.targetFqn, title: r.title });
        }
      }
    }

    // Fingerprints of the relationships that go and of those that stay, for
    // the `extend a -> b` blocks below.
    // Every construct the removal deletes, by file, on the generation before the write.
    const parts: Array<{ file: string | undefined; node: object }> = [];
    const removedNodes = new Set<unknown>();
    for (const [file, doc] of this.documents) {
      const ranges = this.removedRanges(fqn, filename, file);
      for (const rel of resolveRelations(doc.ast, this.workspace)) {
        const cst = (rel.node as { $cstNode?: { offset: number; end: number } }).$cstNode;
        if (isDependent(rel) || (cst && ranges.some((range) => isWithin(cst, range)))) {
          removedNodes.add(rel.node);
          parts.push({ file, node: rel.node as object });
        }
      }
    }
    const keys = this.relationKeys((rel) => removedNodes.has(rel.node));
    const endpointRemoved = (endpoint: string): boolean => isSameOrDescendant(endpoint, fqn);

    const element = buildFqnIndex(this.document(filename).ast).get(fqn)?.node;
    if (!element) throw new Error(`Internal error: the declaration of '${fqn}' is not in '${filename}'`);
    parts.push({ file: filename, node: element as object });
    for (const [file, doc] of this.documents) {
      for (const node of extendElementNodes(doc, fqn)) parts.push({ file, node });
    }
    for (const { block } of this.workspace.extendRelationBlockList().filter(this.orphanedExtendRelation(keys, endpointRemoved))) {
      parts.push({ file: block.file, node: block.node as object });
    }
    parts.push(...policy.closure);

    // Every construct the write deletes, for the stability check of the survivors.
    const deleted = new Set<object>([...parts.map((part) => part.node), ...(policy.plan?.removed ?? [])]);
    const before = this.referenceSnapshot(deleted);

    const snapshot = this.snapshot();
    try {
      // The owned constructs, the closure and the cascade, planned on this
      // generation, are written as one group of edits per file.
      refusedOn('fqn', () => this.applyRemovalGroups(parts, policy.plan, 'fqn'));
      this.rejectChangedReferences(before, new Map(), fqn, { field: 'fqn', action: 'removing' });
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }

    if (!cascade) return { removedRelationships };
    const implicit = policy.plan?.implicitFlowRemovals;
    return {
      removedRelationships,
      ...(policy.deploymentRelationships.length > 0 && { removedDeploymentRelationships: policy.deploymentRelationships }),
      cascaded: policy.cascaded,
      ...(implicit?.length && { implicitFlowRemovals: implicit }),
    };
  }

  /**
   * Rename the element `fqn` to `newName` in place (lc4m-15.30 US-3): the
   * name token of its declaration is replaced — in `name = kind` and in
   * `kind name` form alike — and so is every reference whose target the
   * rename changes, in every file (σ, FR-010): the element and every
   * element below it get the new FQN, and an instance written without a
   * name (`instanceOf a.b`), which LikeC4 names after the element, gets the
   * new id, with the deployment paths under it (D97).
   *
   * A rewritten reference keeps its text when that still resolves to the
   * new target at its place; else the segments that name the renamed
   * element (or such an instance) are replaced, keeping any selector suffix
   * (`api.*` → `gateway.*`); else the full FQN or id is written (FR-011).
   * References that did not resolve before are left as they are (D93).
   * Every other reference must keep resolving to what it resolved to.
   *
   * Rejected before anything changes, with an {@link InvalidWriteError}:
   *  - on `fqn`: no element `fqn` is declared, or an import or text the
   *    parser could not recover names the old name as an identifier or a
   *    dotted segment or holds a reference into the subtree (FR-004, D92);
   *  - on `newName`: it is not a valid element name; an element of that
   *    FQN is already declared; a construct the library does not model
   *    names it as a bare identifier or the leading segment of a dotted
   *    name (D110); an instance named after the element would get an id a
   *    sibling of its node already has, in any file (D97); a reference
   *    cannot be rewritten to a text that resolves to its new target; the
   *    rename would change what another reference links to.
   *
   * The operation is atomic in memory: when any step fails, every file is
   * restored and the error is rethrown.
   *
   * @param fqn     - FQN of the element to rename
   * @param newName - Its new name (one identifier)
   * @returns The new FQN and the files that changed.
   */
  renameElement(fqn: string, newName: string): RenameElementResult {
    checkElementName(newName, 'newName');
    const file = this.findFileContaining(fqn);
    const declaration = file === null ? undefined : buildFqnIndex(this.document(file).ast).get(fqn)?.node;
    const nameToken = declaration && GrammarUtils.findNodeForProperty(declaration.$cstNode, 'name');
    if (file === null || !nameToken) {
      throw new InvalidWriteError('fqn', `no element '${fqn}' is declared in a loaded file`);
    }
    this.requireEditable(file, 'fqn');
    const dot = fqn.lastIndexOf('.');
    const parent = dot === -1 ? undefined : fqn.slice(0, dot);
    const newFqn = parent === undefined ? newName : `${parent}.${newName}`;
    if (this.workspace.has(newFqn)) {
      // LikeC4 reports `Duplicate element name` for two declarations of one FQN.
      throw new InvalidWriteError(
        'newName',
        `an element '${newFqn}' is already declared${parent !== undefined ? ` in '${parent}'` : ' at the model root'} (in a loaded file)`,
      );
    }
    this.rejectAffectedNames(new Set([fqn.slice(dot + 1)]), 'fqn', `renaming '${fqn}'`);
    this.rejectCapturedName(newName, 'element', 'newName', `the new name '${newName}'`);

    const elements = elementSubstitution(this.workspace, fqn, newFqn);
    const instances = renamedInstances(this.referenceCatalogue(), this.deployments, elements);
    for (const instance of instances) {
      if (!this.deployments.has(instance.newId)) continue;
      // LikeC4 reports `Duplicate node name` / `Duplicate instance name` (spikes 05, 06).
      const at = instance.file === undefined ? '' : ` at '${instance.file}:${this.position(instance.file, instance.offset).line}'`;
      throw new InvalidWriteError(
        'newName',
        `the instance '${instance.id}'${at}, declared without a name, takes its id from the element and would become '${instance.newId}', ` +
          `which a node or instance of '${instance.parentId ?? 'the deployment root'}' already has (in a loaded file)`,
      );
    }
    const sigma = new Substitution(elements, new Map(instances.map((instance) => [instance.id, instance.newId])));
    const changedFiles = this.rewriteReferences(sigma, new Map([[file, [{ offset: nameToken.offset, end: nameToken.end, newText: newName }]]]), {
      field: 'newName',
      action: `renaming '${fqn}' to '${newName}'`,
    });
    return { fqn: newFqn, changedFiles };
  }

  /**
   * Move the element `fqn`, with its whole body and the comment lines
   * directly above it, under a new parent or to the top level (lc4m-15.30
   * US-3, FR-020): to the end of the parent's declaration body (given one
   * when it has none), or to the end of the first `model` block of `file`
   * (created when it has none) — of the element's current file when `file`
   * is omitted (D98).  The text is indented for its new place and written
   * with the line ending of its new file.
   *
   * Every reference whose target the move changes (σ: the element and
   * everything below it get their new FQN), and every reference written in
   * the moved text, is written so that it links to σ of its old target at
   * its place: its text when that still resolves, else the text with the
   * segments up to the moved element written as its new path, else the
   * full FQN (FR-011).  The `extend` blocks of the subtree, in every file,
   * follow.  References that did not resolve before are left as they are
   * (D93); every other reference must keep its target.  What LikeC4 derives
   * from the hierarchy — `app.*`, `*` in a scoped view, implicit
   * relationships — changes with the move, as it would by hand (D76).
   *
   * Rejected before anything changes, with an {@link InvalidWriteError}:
   *  - on `fqn`: no element `fqn` is declared, or an import or text the
   *    parser could not recover writes a name from the subtree as an
   *    identifier or dotted segment, or holds a reference into the
   *    subtree (FR-004, D92, D110);
   *  - on `parent`: no element `parent` is declared; it is the element or
   *    lies below it; the move changes neither the parent nor the file; an
   *    element with the new FQN is already declared; the move would make a
   *    relationship or a dynamic step join an element and its ancestor
   *    (LikeC4: `Invalid parent-child relationship`); a deployment path
   *    through an instance would name an element outside the instance's
   *    element (FR-010; listed in `related`); a reference cannot be written
   *    so that it links to its new target; another reference would link to
   *    something else; a move to another file of text with an `icon` or a
   *    `link` relative to its file (`./…`, `../…`; D85, D99) — on `file`
   *    when `file` chose that file;
   *  - on `file`: given with a parent; not a loaded file; a top-level move
   *    into the element's own file at the top level (nothing to change).
   *
   * The operation is atomic in memory: when any step fails, every file is
   * restored and the error is rethrown.
   *
   * @param fqn    - FQN of the element to move
   * @param target - The new parent, or `null` and optionally the file, for the top level
   * @returns The new FQN and the files that changed.
   * An optional `block` (CLI `--block`, batch `block`) selects a top-level model
   * block and its scope. A parent, extension or conflicting file fails on `block`.
   * Address errors name the offending field. Destination failures use a supplied
   * `file`, otherwise `block`. Moving to the current top-level block changes no files.
   */
  moveElement(fqn: string, target: MoveElementTarget): MoveElementResult {
    if (target.extend !== undefined) checkReferenceForm(fqn, 'fqn');
    const selected = target.extend === undefined || target.block !== undefined ? undefined : this.logicalExtendPlacement(target.parent, target);
    const file = selected ? this.workspace.declarationName(fqn)?.file ?? null : this.findFileContaining(fqn);
    const declaration = file === null ? undefined : buildFqnIndex(this.document(file).ast).get(fqn)?.node;
    if (file === null || !declaration?.$cstNode) {
      throw new InvalidWriteError('fqn', selected ? `expected one authored declaration of '${fqn}'` : `no element '${fqn}' is declared in a loaded file`);
    }
    const parent = target.parent;
    const addressed = target.block === undefined ? undefined : checkPlacementAddress('model', target.block,
      { file: target.file, nested: parent !== null || target.extend !== undefined }, this.documents, this.editableScope());
    if (parent !== null && target.file !== undefined) {
      throw new InvalidWriteError('file', `'file' is accepted for a move to the top level only; under '${parent}' the element goes into the file of its declaration`);
    }
    if (target.file !== undefined) checkFile(target.file, this.editableFiles ?? this.sources.keys());
    let destination: string;
    if (parent !== null) {
      if (isSameOrDescendant(parent, fqn)) {
        throw new InvalidWriteError('parent', `'${parent}' is the element '${fqn}' or lies below it`);
      }
      const parentFile = selected?.address.file ?? this.findFileContaining(parent);
      if (parentFile === null) throw new InvalidWriteError('parent', `no element '${parent}' is declared in a loaded file`);
      destination = parentFile;
    } else {
      destination = addressed?.file ?? target.file ?? file;
    }
    this.requireEditable(file, 'fqn');
    if (selected) {
      const source = this.document(file);
      const errors = this.fileErrors(file, source.fullText, source);
      if (errors.length > 0) throw new InvalidWriteError('fqn', 'the source declaration file has syntax errors: ' + errors.join('; '));
    } else this.requireEditable(destination, parent !== null ? 'parent' : 'file');
    const dot = fqn.lastIndexOf('.');
    const oldParent = dot === -1 ? null : fqn.slice(0, dot);
    const field = parent === null && target.file !== undefined ? 'file' : 'parent';
    if (selected && declaration.$container === selected.block.node.body) return { fqn, changedFiles: [] };
    const syntaxField = destinationField(!!addressed, target.file !== undefined, field);
    if (addressed && declaration.$container === addressed.node) return { fqn, changedFiles: [] };
    if (!selected && !addressed && parent === oldParent && destination === file) {
      throw new InvalidWriteError(field, `moving '${fqn}' there changes neither its parent nor its file`);
    }
    const name = fqn.slice(dot + 1);
    const newFqn = parent === null ? name : `${parent}.${name}`;
    if (newFqn !== fqn && this.workspace.has(newFqn)) {
      // LikeC4 reports `Duplicate element name` for two declarations of one FQN.
      throw new InvalidWriteError(
        field,
        `an element '${newFqn}' is already declared${parent !== null ? ` in '${parent}'` : ' at the model root'} (in a loaded file)`,
      );
    }
    if (destination !== file) {
      const [relative] = relativeValues(declaration);
      if (relative) {
        throw new InvalidWriteError(
          syntaxField,
          `the ${relative.kind} '${relative.value}' at '${file}:${this.position(file, relative.offset).line}' is resolved relative to '${file}' ` +
            `and would point elsewhere from '${destination}'`,
        );
      }
    }
    const elements = elementSubstitution(this.workspace, fqn, newFqn);
    this.rejectAffectedNames(new Set([...elements.keys()].map((old) => old.slice(old.lastIndexOf('.') + 1))), 'fqn', `moving '${fqn}'`);
    const sigma = new Substitution(elements, new Map());
    this.rejectParentChild(sigma, field, `moving '${fqn}' to '${newFqn}'`);

    // The declaration text leaves its place and is appended at the new one.
    const source = this.document(file);
    const moved = declarationText(source.fullText, declaration.$cstNode.offset, declaration.$cstNode.end);
    const cut = buildRemovalEdit(source.fullText, moved.offset, moved.end);
    const cutEdit: TextEdit = { offset: cut.offset, end: cut.end, newText: cut.newText };
    const destinationDoc = this.document(destination);
    if (addressed) this.checkDestinationSyntax(destination, target.file !== undefined);
    const sameFile = destination === file;
    let inserts = selected?.inserts;
    if (!selected && parent !== null) {
      const parentNode = buildFqnIndex(destinationDoc.ast).get(parent)!.node;
      inserts = BodyInsertions.forDeclaration(parentNode, destinationDoc.fullText, getNodeIndent(parentNode, destinationDoc.fullText));
    } else if (!selected) {
      const placement = addressed ? addressedPlacement('model', addressed) : chooseBlockPlacement('model', this.editableDocuments(), destination);
      const block = placement.block as { $cstNode?: Parameters<typeof BodyInsertions.forBlock>[0] } | undefined;
      if (block?.$cstNode) inserts = BodyInsertions.forBlock(block.$cstNode, destinationDoc.fullText, getNodeIndent(block, destinationDoc.fullText));
    }
    const edits = new Map<string, TextEdit[]>();
    const transfer = selected && renderMovedDeclaration(moved, selected.inserts.innerIndent, lineEndingOf(destinationDoc.fullText));
    if (inserts) {
      inserts.append((transfer?.text ?? indented(moved.text, inserts.innerIndent, moved.verbatim)) + '\n');
      edits.set(destination, inserts.apply(sameFile ? [cutEdit] : []));
    } else {
      edits.set(destination, [blockInsertEdit('model', destinationDoc, {}, (indent) => indented(moved.text, indent, moved.verbatim))]);
    }
    if (!sameFile) edits.set(file, [cutEdit]);

    const changedFiles = this.rewriteReferences(sigma, edits, { field, syntaxField, action: `moving '${fqn}' to '${newFqn}'` }, {
      file,
      offset: declaration.$cstNode.offset,
      end: declaration.$cstNode.end,
      destination,
      fqn: newFqn,
      ...(selected && transfer && { authored: {
        carry: transfer.carry,
        verify: this.verifyLogicalExtendChild(parent!, selected.address, newFqn, field),
      } }),
    });
    return { fqn: newFqn, changedFiles };
  }

  /**
   * Throw when σ would make a relationship or a dynamic step join an
   * element and its ancestor (LikeC4: `Invalid parent-child relationship`):
   * the model relationships of every file (at any nesting level and in
   * `extend` bodies, a sourceless one starting at its owner) and each
   * recovered transition of a dynamic view, including later chain segments.
   *
   * @throws {InvalidWriteError} on `field`
   */
  private rejectParentChild(sigma: Substitution, field: string, action: string): void {
    const reject = (what: string, file: string, source: string, target: string): never => {
      throw new InvalidWriteError(
        field,
        `${action} would make the ${what} '${source} -> ${target}' in '${file}' join '${sigma.element(source)}' and '${sigma.element(target)}', ` +
          `an element and its ancestor (LikeC4: Invalid parent-child relationship)`,
      );
    };
    const joins = (source: string, target: string): boolean =>
      !isSameHierarchy(source, target) && isSameHierarchy(sigma.element(source), sigma.element(target));
    for (const [file, doc] of this.documents) {
      for (const relation of resolveRelations(doc.ast, this.workspace)) {
        if (relation.resolved && joins(relation.sourceFqn, relation.targetFqn)) reject('relationship', file, relation.sourceFqn, relation.targetFqn);
      }
    }
    const statements = new Map<ViewStepStatementEntry, string>();
    const targets = new Map<ViewAstNode, string>();
    for (const entry of this.referenceCatalogue().entries()) {
      if (entry.stepReference?.role !== 'step-endpoint') continue;
      statements.set(entry.stepReference.statement, entry.file);
      if (entry.target && 'model' in entry.target) targets.set(entry.node, entry.target.model);
    }
    const endpoint = (ref: ViewAstNode | undefined): string | undefined => {
      const node = ref?.modelElement as ViewAstNode | undefined;
      return node && targets.get(node);
    };
    for (const [statement, file] of statements) {
      let previous: string | undefined;
      for (const { node } of statement.segments) {
        const step = writtenStep(node);
        const source = step.left ? endpoint(step.left) : previous;
        const target = endpoint(step.right);
        if (source !== undefined && target !== undefined && joins(source, target)) reject('step', file, source, target);
        previous = target;
      }
    }
  }

  /**
   * Declare a new kind of `type` — `element`, `relationship` or
   * `deploymentNode` — named `name`, with optional defaults (lc4m-15.30
   * US-6): `title`, `summary` (not for a relationship kind), `description`,
   * `technology`, `tags` and `links`.  It is written at the end of the first
   * `specification` block of `opts.file`, else of the first file in LikeC4's
   * document order with a `specification` block, else of the first file
   * with a `model` block, else of the first file (FR-021, D62); a block is
   * created when that file has none, never a second one.
   *
   * The three kind types are separate name spaces, and a tag may have the
   * name of a kind (D67).  Rejected, with nothing changed
   * (`InvalidWriteError`):
   *  - on `type`: not one of the three kind types;
   *  - on `name`: a name LikeC4's grammar does not accept for that
   *    declaration (`element view`; `element model` is accepted); a kind of
   *    that type declared in a loaded file;
   *  - on `summary`: a summary for a relationship kind;
   *  - on `tags[i]`: an undeclared tag;
   *  - on `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string): a faulty link;
   *  - on `file`: a file that is not loaded.
   * With `opts.block` (batch `block`, CLI `--block`), append to that existing block.
   * Invalid addresses fail on `block` or its fields. A conflicting file fails on
   * `block`. Destination syntax errors use `file` if supplied, otherwise `block`.
   */
  addKind(type: KindType, name: string, opts: AddKindOpts = {}): SpecificationWriteResult {
    checkKindType(type);
    if (!isSpecificationName(type, name)) {
      throw new InvalidWriteError('name', `${JSON.stringify(name)} is not accepted by LikeC4 as the name of ${type === 'element' ? 'an' : 'a'} ${type} kind`);
    }
    this.rejectDeclaredName(type, name);
    this.checkKindDefaults(type, opts, false);
    const placement = this.additionPlacement('specification', opts.file, opts.block);
    const doc = this.document(placement.file);
    const edit = blockInsertEdit('specification', doc, placement, (indent) =>
      indent + generateKind(type, name, opts, indent, lineEndingOf(doc.fullText)),
    );
    return this.writeSpecification(new Map([[placement.file, [edit]]]), 'name', destinationField(opts.block !== undefined, opts.file !== undefined, 'name'));
  }

  /**
   * Change the defaults, notation and style fields of the kind in place.
   * Supplied text replaces every occurrence and `null` clears it. Tags and
   * links replace the written lists. Each supplied style field is patched
   * independently, as is a relationship kind's direct `multiple`.
   * For element and deployment node kinds, `style: null` removes all style
   * blocks and their own comments. With no style blocks this alone changes
   * no files. A relationship kind rejects the reset on `style`.
   *
   * Rejected, with nothing changed (`InvalidWriteError`):
   *  - on `type`: not one of the three kind types;
   *  - on `name`: no such kind is declared, or it is declared more than once
   *    (D94);
   *  - on `patch`: an empty patch;
   *  - on `summary`: a summary for a relationship kind;
   *  - on `tags[i]`: an undeclared tag;
   *  - on `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string): a faulty link;
   *  - on `title`: a relationship kind's title change that would make an
   *    `extend a -> b` block start or stop applying to a relationship of
   *    that kind written without a title — LikeC4 matches the blocks by the
   *    effective title (D100); `related` lists the blocks
   *    (`construct: 'extend-block'`).
   */
  updateKind(type: KindType, name: string, patch: UpdateKindPatch): SpecificationWriteResult {
    checkKindType(type);
    const [declaration, ...more] = this.specificationDeclarations(type, name);
    if (!declaration) throw new InvalidWriteError('name', `no ${type} kind '${name}' is declared in a loaded file`);
    if (more.length > 0) {
      const related: RelatedConstruct[] = [declaration, ...more].map(({ file, node }) => ({
        ...this.position(file, node.kind?.$cstNode?.offset ?? node.$cstNode?.offset ?? 0),
        construct: 'kind-declaration',
      }));
      throw new InvalidWriteError('name', `the ${type} kind '${name}' is declared ${related.length} times; LikeC4 reports each copy as a duplicate`, related);
    }
    if (!KIND_PATCH_KEYS.some((key) => patch[key] !== undefined)) {
      throw new InvalidWriteError('patch', `nothing to change: give at least one of ${KIND_PATCH_KEYS.join(', ')}`);
    }
    this.checkKindDefaults(type, patch, true);
    const doc = this.document(declaration.file);
    const edits = updateKindEdits(declaration.node, type, doc, patch);
    if (patch.style === null && !edits.length) return { changedFiles: [] };
    if (type === 'relationship' && patch.title !== undefined && edits.length > 0) {
      const next = this.parser.parse(applyEdits(doc.fullText, withLineEnding(edits, lineEndingOf(doc.fullText))));
      const [kind] = specificationDeclarations(next.ast, type, name);
      if (next.errors.length === 0 && kind) {
        this.rejectKindTitleChange(name, readKindSpec(kind, declaration.file, true).defaults.title ?? '');
      }
    }
    return this.writeSpecification(new Map([[declaration.file, edits]]), 'name');
  }

  private checkKindDefaults(type: KindType, defaults: UpdateKindPatch, patch: boolean): void {
    if (type === 'relationship' && defaults.summary !== undefined) {
      throw new InvalidWriteError('summary', 'a relationship kind has no summary in LikeC4');
    }
    const { multiple, style, tags, links } = defaults;
    if (multiple !== undefined) {
      if (type !== 'relationship') throw new InvalidWriteError('multiple', 'use style.multiple for element and deployment node kinds');
      if (typeof multiple !== 'boolean' && !(patch && multiple === null)) {
        throw new InvalidWriteError('multiple', patch ? 'expected a boolean or null' : 'expected a boolean');
      }
    }
    if (patch && style === null) {
      if (type === 'relationship') throw new InvalidWriteError('style', "a relationship kind's style cannot be reset as a whole");
    } else if (style !== undefined && (style === null || typeof style !== 'object' || Array.isArray(style))) {
      throw new InvalidWriteError('style', 'expected an object with style fields');
    }
    checkStyle(style ?? undefined, type === 'relationship' ? 'relationship' : 'element', this.workspace, 'style', patch);
    checkTags(tags, this.workspace);
    checkLinks(links);
  }

  /**
   * Declare a new tag `name` (without `#`; lc4m-15.30 US-6), at the end of
   * the first `specification` block of `opts.file` or of the default file,
   * as {@link addKind} places a kind.  A tag may have the name of a kind.
   *
   * Rejected, with nothing changed (`InvalidWriteError`): on `name`, a name
   * LikeC4's grammar does not accept for a tag, or a tag declared in a
   * loaded file; on `file`, a file that is not loaded; on `color`, an invalid
   * color literal or reference.
   * With `opts.block` (batch `block`, CLI `--block`), append to that existing block.
   * Invalid addresses fail on `block` or its fields. A conflicting file fails on
   * `block`. Destination syntax errors use `file` if supplied, otherwise `block`.
   */
  addTag(name: string, opts: AddTagOpts = {}): SpecificationWriteResult {
    if (!isSpecificationName('tag', name)) {
      throw new InvalidWriteError('name', `${JSON.stringify(name)} is not accepted by LikeC4 as the name of a tag`);
    }
    this.rejectDeclaredName('tag', name);
    const color = opts.color === undefined ? undefined : checkTagColor(opts.color, this.workspace);
    const placement = this.additionPlacement('specification', opts.file, opts.block);
    const edit = blockInsertEdit('specification', this.document(placement.file), placement, (indent) => indent + generateTag(name, color));
    return this.writeSpecification(new Map([[placement.file, [edit]]]), 'name', destinationField(opts.block !== undefined, opts.file !== undefined, 'name'));
  }

  /** Edit a tag's optional color in its declaring file; `null` clears it. */
  updateTag(name: string, patch: UpdateTagPatch): SpecificationWriteResult {
    const { file, node } = this.soleDeclaration('tag', name);
    const value = patch.color === null ? null : checkTagColor(patch.color, this.workspace);
    const edits = updateTagColorEdits(node, this.document(file), value);
    return this.writeSpecification(new Map([[file, edits]]), 'color');
  }

  /**
   * Add a named color to a loaded specification.
   * With `opts.block` (batch `block`, CLI `--block`), append to that existing block.
   * Invalid addresses fail on `block` or its fields. A conflicting file fails on
   * `block`. Destination syntax errors use `file` if supplied, otherwise `block`.
   */
  addColor(name: string, value: string, opts: { file?: string; block?: BlockAddress } = {}): SpecificationWriteResult {
    this.checkColorName(name);
    this.rejectDeclaredName('color', name);
    const literal = checkColorLiteral(value);
    const placement = this.additionPlacement('specification', opts.file, opts.block);
    const edit = blockInsertEdit('specification', this.document(placement.file), placement, (indent) => `${indent}color ${name} ${literal}`);
    return this.writeSpecification(new Map([[placement.file, [edit]]]), 'value', destinationField(opts.block !== undefined, opts.file !== undefined, 'value'));
  }

  /** Update the literal of a named color in its declaring file. */
  updateColor(name: string, value: string): SpecificationWriteResult {
    this.checkColorName(name);
    const { file, node } = this.soleDeclaration('color', name);
    const edit = updateColorEdit(node, checkColorLiteral(value));
    if (!edit) throw new InvalidWriteError('name', `color '${name}' has no literal to update in '${file}'`);
    return this.writeSpecification(new Map([[file, [edit]]]), 'value');
  }

  /**
   * Rename one custom color and all typed uses in the library, via `rename-color`
   * or in a `renameColor` batch operation. Strings, markdown, comments, keywords,
   * theme tokens and the color literal stay untouched.
   * @throws {InvalidWriteError} on `name` for a missing, duplicate or read-only
   * declaration or read-only use, on `newName` for an invalid or occupied name,
   * capture or invalid result. Imports and unrecovered text block either name.
   */
  renameColor(name: string, newName: string): SpecificationWriteResult {
    const sites = this.colorSites(name);
    const declaration = this.selectedColor(name, sites);
    this.checkColorEdits(name, sites);
    this.checkColorName(newName, 'newName');
    const next = this.colorSites(newName);
    if (next.declarations.length) {
      this.rejectColorPlaces('newName', `color '${newName}' is already declared`, next.declarations.map(d => d.place));
    }
    const occupied = [...next.references.map(r => r.place), ...next.imports, ...next.unrecovered];
    if (occupied.length) this.rejectColorPlaces('newName', `cannot capture '${newName}'`, occupied);
    const edits = new Map<string, TextEdit[]>();
    for (const { file, offset, end } of [declaration, ...sites.references]) {
      const group = edits.get(file) ?? [];
      group.push({ offset, end, newText: newName });
      edits.set(file, group);
    }
    const verify = this.strictReferenceCheck({ field: 'newName', action: 'renaming', subject: `color '${name}'` });
    return this.writeSpecification(edits, 'newName', 'newName', verify);
  }

  private colorSites(name: string, checkSyntax = false): ColorSites {
    const sites: ColorSites = { declarations: [], references: [], imports: [], unrecovered: [], diagnostics: [] };
    const projects = this.projectInventory ?? [{ id: undefined, files: [...this.documents.keys()] }];
    for (const { id, files } of projects) {
      const local = id === this.boundProject?.id;
      const documents = new Map(files.map(file => [file, this.documents.get(file) ?? this.providerDocuments.get(file)!]));
      const { views, workspace } = local
        ? { views: this.views, workspace: this.workspace }
        : planGeneration(documents, this.projectIndexes!.get(id!), id);
      const sources = [...documents].map(([file, parsed]) => ({ file, parsed }));
      const globals = local ? this.globals : new GlobalsIndex(sources.map(({ file, parsed }) => ({ file, ast: parsed.ast })), workspace.fileKey);
      const place = (file: string, offset: number, construct: RelatedConstruct['construct']): RelatedConstruct => {
        const { view } = this.viewAt(file, offset, views);
        const shared = views.blocks().find(block => block.file === file && block.styles.some(({ node }) => {
          const cst = node.$cstNode;
          return cst !== undefined && cst.offset <= offset && offset < cst.end;
        }));
        return { ...this.position(file, offset), construct, ...(!local && { project: id }),
          ...(view !== undefined && { view }), ...(shared && { viewsBlock: { file, index: shared.ordinal } }),
          ...this.globalAt(file, offset, globals) };
      };
      for (const { file, parsed } of sources) {
        const editable = local && (!this.editableFiles || this.editableFiles.has(file));
        if (checkSyntax) {
          // Parser recovery may report several errors at a single token.
          const positions = new Set<string>();
          for (const diagnostic of this.colorDiagnostics(file, parsed)) {
            const key = `${diagnostic.line}:${diagnostic.column}`;
            if (positions.has(key)) continue;
            positions.add(key);
            sites.diagnostics.push(local ? diagnostic : { ...diagnostic, project: id });
          }
        }
        for (const node of specificationDeclarations(parsed.ast, 'color', name)) {
          const range = colorNameRange(node);
          sites.declarations.push({ file, node, ...range, editable, place: place(file, range.offset, 'color-declaration') });
        }
        for (const ref of customColorReferences(parsed.ast, name)) {
          sites.references.push({ file, ...ref, editable,
            place: place(file, ref.offset, ref.icon ? 'icon-color-reference' : 'color-reference') });
        }
        for (const declaration of readImportDeclarations(parsed, file, id ?? 'default', undefined, this.projectIndexes)) {
          for (const item of declaration.items) {
            if (item.name === name) sites.imports.push(place(file, item.range.offset, 'import-item'));
          }
        }
      }
      const inventory = unmodelledInventory(sources, views, id !== undefined);
      for (const hit of affectedNameHits(inventory, new Set([name]), 'element')) {
        if (hit.place === 'unrecovered') sites.unrecovered.push(place(hit.file, hit.segments[0]!.offset, 'unrecovered'));
      }
    }
    return sites;
  }

  private selectedColor(name: string, sites: ColorSites) {
    const [declaration, ...more] = sites.declarations;
    if (!declaration) throw new InvalidWriteError('name', `no color '${name}' is declared in a loaded file`);
    if (more.length) this.rejectColorPlaces('name', `duplicate color '${name}'`, sites.declarations.map(d => d.place));
    return declaration;
  }

  private checkColorEdits(name: string, sites: ColorSites): void {
    const blocked = [...sites.declarations, ...sites.references].filter(site => !site.editable).map(site => site.place);
    blocked.push(...sites.imports, ...sites.unrecovered, ...sites.diagnostics);
    if (blocked.length) this.rejectColorPlaces('name', `cannot edit every use of color '${name}'`, blocked);
  }

  private rejectColorPlaces(field: string, detail: string, places: RelatedConstruct[]): never {
    throw new InvalidWriteError(field, `${detail}: ${this.placesDetail(places)}`, places);
  }

  private placesDetail(places: readonly RelatedConstruct[]): string {
    return places.map(({ construct, file, line, column, project, view, viewsBlock, global }) => {
      const context = view ? ` (view ${view})` : global ? ` (${global.type} ${global.name})`
        : viewsBlock ? ` (views ${viewsBlock.file}#${viewsBlock.index})` : '';
      return `${project ? `[${project}] ` : ''}${construct} at ${file}:${line}:${column}${context}`;
    }).join(', ');
  }

  /**
   * Remove a custom color. By default any use prevents removal. With `replacement`
   * rewrite all typed uses. With `cascade: true` remove their properties or tag
   * clauses and own comments, retaining owners. The same options apply to
   * `remove-color` and the `removeColor` batch operation.
   * @throws {InvalidWriteError} on `replacement` for an invalid replacement or
   * conflicting options, on `name` for missing or duplicate declarations, unsafe
   * references, read-only edits or invalid syntax. Refusals leave every file intact.
   */
  removeColor(name: string, options: RemoveColorOptions = {}): RemoveColorResult {
    const { replacement, cascade } = options;
    if (replacement !== undefined && cascade === true) {
      throw new InvalidWriteError('replacement', 'a replacement cannot be combined with a cascade');
    }
    if (replacement !== undefined || cascade === true) return this.removeColorWithUses(name, replacement);
    const declaration = this.soleDeclaration('color', name);
    const related: RelatedConstruct[] = [];
    for (const [file, doc] of this.documents) {
      const uses: RelatedConstruct[] = customColorReferences(doc.ast, name).map(({ offset, icon }) => ({
        ...this.position(file, offset),
        construct: icon ? 'icon-color-reference' : 'color-reference',
      }));
      uses.push(...this.colorDiagnostics(file, doc));
      related.push(...uses.sort((left, right) => left.line - right.line || left.column - right.column));
    }
    if (related.length > 0) {
      const locations = related.map(({ file, line, column }) => `${file}:${line}:${column}`).join(', ');
      throw new InvalidWriteError('name', `cannot prove that color '${name}' is unused. Check the references and syntax at ${locations}`, related);
    }
    return this.writeRemoval(declaration, true);
  }

  private colorDiagnostics(file: string, doc: ParsedDocument): RelatedConstruct[] {
    const diagnostics: RelatedConstruct[] = [];
    for (const error of doc.errors) {
      const position = hasPosition(error.line) && hasPosition(error.column) ? error : endOfFile(doc.fullText);
      diagnostics.push({ file, line: position.line, column: position.column, construct: 'syntax-diagnostic' });
    }
    if (doc.errors.length === 0 && checkBraceBalance(doc.fullText) !== null) {
      diagnostics.push({ file, ...endOfFile(doc.fullText), construct: 'syntax-diagnostic' });
    }
    return diagnostics;
  }

  private checkColorReplacement(name: string, replacement: string): void {
    if (name !== replacement && typeof replacement === 'string') {
      const parsed = parseTagColor(replacement);
      if (parsed?.themeColor) return;
      if (parsed?.customColor && !isInheritedColorName(replacement)) {
        const declared = this.specificationDeclarations('color', replacement);
        if (declared.length > 1) {
          this.rejectColorPlaces('replacement', `duplicate color '${replacement}'`, this.paletteLocations('color', declared));
        }
        const literal = declared[0]?.node.color;
        if (literal && validColorLiteral(literal)) return;
      }
    }
    throw new InvalidWriteError('replacement', 'choose another declared color or a theme token');
  }

  private removeColorWithUses(name: string, replacement: string | undefined): RemoveColorResult {
    const sites = this.colorSites(name, true);
    const declaration = this.selectedColor(name, sites);
    if (replacement !== undefined) this.checkColorReplacement(name, replacement);
    this.checkColorEdits(name, sites);
    const edits = new Map<string, TextEdit[]>([[declaration.file, this.declarationRemovalEdits(declaration, true)]]);
    const cascaded: CascadedColorReference[] = [];
    const cuts = new Map<string, Array<{ offset: number; end: number }>>();
    for (const { file, offset, end, node, icon, place } of sites.references) {
      if (replacement !== undefined) {
        const group = edits.get(file) ?? [];
        group.push({ offset, end, newText: replacement });
        edits.set(file, group);
      } else {
        const ranges = cuts.get(file) ?? [];
        ranges.push(colorConstructRange(node));
        cuts.set(file, ranges);
        const { construct, ...position } = place;
        cascaded.push({ ...position, role: icon ? 'icon-color-reference' : 'color-reference' });
      }
    }
    for (const [file, ranges] of cuts) {
      const fixed = edits.get(file) ?? [];
      const removal = ownedRemovalEdits(this.document(file).fullText, ranges, fixed);
      edits.set(file, [...fixed, ...removal.edits]);
    }
    const verify = this.strictReferenceCheck({ field: 'name', action: 'removing', subject: `color '${name}'` });
    const result = this.writeSpecification(edits, 'name', 'name', verify);
    return replacement === undefined ? { ...result, cascaded } : result;
  }

  private checkColorName(name: string, field = 'name'): void {
    if (!isSpecificationName('color', name) || isInheritedColorName(name)) {
      throw new InvalidWriteError(field, `${JSON.stringify(name)} cannot be used as a LikeC4 custom color name`);
    }
  }

  /**
   * Rename the kind of `type` named `name` to `newName` (lc4m-15.30 US-7):
   * the declaration and every FR-002 place of that kind type, or — for an
   * element or deployment node kind — of the shared type (`where … kind is`,
   * participant kind conditions, positive and negated), that names it, in
   * every file.  Places of another kind
   * type with the same spelling, and text inside string and markdown
   * values, are untouched.  Each changed file is written once.
   *
   * Rejected, with nothing changed (`InvalidWriteError`):
   *  - on `type`: not one of the three kind types;
   *  - on `name`: no such kind is declared, or it is declared more than
   *    once (D94); an import or text the parser could not recover names it
   *    (FR-004, D92); a shared place names it or `newName` while `name` is
   *    also a kind of the other of the element and deployment node types
   *    (D78; `related` lists the conditions, `construct: 'where-condition'`);
   *  - on `newName`: a name LikeC4's grammar does not accept for that
   *    declaration, or a kind of that type already declared; a shared place
   *    names `name` or `newName` while `newName` is a kind of the other type
   *    (D78, `related` as above), or such a construct the library does not
   *    resolve names `newName`; an edit that would not parse.
   */
  renameKind(type: KindType, name: string, newName: string): SpecificationWriteResult {
    checkKindType(type);
    const declaration = this.soleDeclaration(type, name);
    if (!isSpecificationName(type, newName)) {
      throw new InvalidWriteError('newName', `${JSON.stringify(newName)} is not accepted by LikeC4 as the name of ${type === 'element' ? 'an' : 'a'} ${type} kind`);
    }
    this.rejectDeclaredName(type, newName, 'newName');
    const classes = kindNameClasses(type);
    this.rejectAffectedNames(new Set([name]), 'name', `renaming the ${type} kind '${name}'`, classes);
    const places = this.kindPlaceList();
    if (type !== 'relationship') this.rejectSharedKindName(type, name, newName, places);
    return this.writeRename(declaration, places.filter((place) => namesKindOf(place, type) && place.name === name), newName);
  }

  /**
   * Rename the tag `name` to `newName` (both without `#`; lc4m-15.30 US-7):
   * the declaration and every tag reference (`#name`) in every file.  Only
   * the name token of a reference changes: spaces, line breaks and comments
   * between its `#` and the name stay.  The tag's color block is kept;
   * `#name` inside string and markdown values is untouched.  Each changed
   * file is written once.
   *
   * Rejected, with nothing changed (`InvalidWriteError`): on `name`, no
   * such tag is declared, it is declared more than once (D94), or a
   * construct the library does not resolve names it (FR-004, D92); on
   * `newName`, a name LikeC4's grammar does not accept for a tag, a tag
   * already declared, or an edit that would not parse.
   */
  renameTag(name: string, newName: string): SpecificationWriteResult {
    const declaration = this.soleDeclaration('tag', name);
    if (!isSpecificationName('tag', newName)) {
      throw new InvalidWriteError('newName', `${JSON.stringify(newName)} is not accepted by LikeC4 as the name of a tag`);
    }
    this.rejectDeclaredName('tag', newName, 'newName');
    this.rejectAffectedNames(new Set([name]), 'name', `renaming the tag '${name}'`, ['tag']);
    const places = this.kindPlaceList().filter((place) => place.kindType === 'tag' && place.name === name);
    return this.writeRename(declaration, places, newName);
  }

  /**
   * Remove the declaration of the kind of `type` named `name` (lc4m-15.30
   * US-7).  An emptied `specification { }` block is kept (D94).
   *
   * Rejected, with nothing changed:
   *  - `InvalidWriteError` on `type`: not one of the three kind types;
   *  - `InvalidWriteError` on `name`: no such kind is declared, or it is
   *    declared more than once (D94);
   *  - {@link ReferencedRemovalError} on `name` while the kind is used:
   *    `references` lists every FR-002 place of its type, or of the shared
   *    type for an element or deployment node kind, that names it, `role` the place name (D128), and every construct
   *    the library does not resolve that names it, `role` `opaque-flow`,
   *    `global-or-import` or `unrecovered`; all with `cascadable: false`.
   */
  removeKind(type: KindType, name: string): SpecificationWriteResult {
    checkKindType(type);
    const declaration = this.soleDeclaration(type, name);
    const uses = this.kindPlaceList().filter((place) => namesKindOf(place, type) && place.name === name);
    this.rejectUsedName(uses, name, kindNameClasses(type), `the ${type} kind '${name}'`);
    return this.writeRemoval(declaration);
  }

  /**
   * Remove the declaration of the tag `name` (without `#`; lc4m-15.30 US-7).
   * An emptied `specification { }` block is kept (D94).
   *
   * Rejected, with nothing changed: `InvalidWriteError` on `name` when no
   * such tag is declared or it is declared more than once (D94);
   * {@link ReferencedRemovalError} on `name` while the tag is used, listing
   * its uses as {@link removeKind} does.  A use counts by its name token,
   * which spaces, line breaks and comments may part from its `#`; its
   * position is the `#`.
   */
  removeTag(name: string): SpecificationWriteResult {
    const declaration = this.soleDeclaration('tag', name);
    const uses = this.kindPlaceList().filter((place) => place.kindType === 'tag' && place.name === name);
    this.rejectUsedName(uses, name, ['tag'], `the tag '${name}'`);
    return this.writeRemoval(declaration);
  }

  /** The one declaration of `name` of `type`; throws on `name` when there is none or more than one (D94). */
  private soleDeclaration(type: SpecificationDeclarationType, name: string): { file: string; node: ReturnType<typeof specificationDeclarations>[number] } {
    const [declaration, ...more] = this.specificationDeclarations(type, name);
    const subject = type === 'tag' || type === 'color' ? `${type} '${name}'` : `${type} kind '${name}'`;
    if (!declaration) throw new InvalidWriteError('name', `no ${subject} is declared in a loaded file`);
    if (more.length > 0) {
      const related = type === 'tag' || type === 'color' ? this.paletteLocations(type, [declaration, ...more]) : undefined;
      throw new InvalidWriteError('name', `the ${subject} is declared ${more.length + 1} times; LikeC4 reports each copy as a duplicate`, related);
    }
    return declaration;
  }

  /** The FR-002 places of the loaded files (lc4m-15.30), in load order. */
  private kindPlaceList(): KindPlace[] {
    return kindPlaces([...this.documents].map(([file, parsed]) => ({ file, parsed })), this.views);
  }

  /**
   * Throw when a shared place (`where … kind is`, participant kind
   * conditions) names `name` or `newName` and either is also a kind of the
   * other of the element and deployment node types (FR-002 step 2, D78):
   * LikeC4 matches those places by name against both types, so neither
   * rewriting nor keeping the text keeps what they select.  A construct the
   * library does not resolve that names `newName` as a shared kind counts
   * too (the one naming `name` is rejected before).
   *
   * @throws {InvalidWriteError} on `name` when `name` is the other type's, else on `newName`; `related` lists the conditions
   */
  private rejectSharedKindName(type: 'element' | 'deploymentNode', name: string, newName: string, places: readonly KindPlace[]): void {
    const other = type === 'element' ? 'deploymentNode' : 'element';
    const shared = [name, newName].filter((kind) => this.specificationDeclarations(other, kind).length > 0);
    if (shared.length === 0) return;
    const field = shared.includes(name) ? 'name' : 'newName';
    const conditions = places.filter((place) => place.kindType === 'shared' && (place.name === name || place.name === newName));
    if (conditions.length > 0) {
      const related: RelatedConstruct[] = conditions.map((place) => ({ ...this.position(place.file, place.constructOffset), construct: 'where-condition' }));
      throw new InvalidWriteError(
        field,
        `'${shared.join("' and '")}' ${shared.length > 1 ? 'are' : 'is'} also ${other === 'element' ? 'an element' : 'a deployment node'} kind, and LikeC4 matches ` +
          `the kind conditions ${related.map((r) => `at '${r.file}:${r.line}:${r.column}'`).join(', ')} against both types: renaming the ${type} kind '${name}' ` +
          `to '${newName}' would change what they select`,
        related,
      );
    }
    if (shared.includes(newName)) {
      this.rejectAffectedNames(new Set([newName]), 'newName', `renaming the ${type} kind '${name}' to '${newName}', also ${other === 'element' ? 'an element' : 'a deployment node'} kind,`, ['sharedKind']);
    }
  }

  /**
   * Throw a {@link ReferencedRemovalError} on `name` when the removed kind
   * or tag `name` is used: at the FR-002 places `uses`, or by a construct
   * the library does not resolve (names of `classes` in the unmodelled-name
   * inventory, affected mode).  None is cascadable.
   */
  private rejectUsedName(uses: readonly KindPlace[], name: string, classes: readonly UnmodelledNameClass[], subject: string): void {
    this.unmodelled ??= unmodelledInventory([...this.documents].map(([file, parsed]) => ({ file, parsed })), this.views, this.boundProject !== undefined);
    const hits = classes.flatMap((nameClass) => affectedNameHits(this.unmodelled!, new Set([name]), nameClass));
    const unique = [...new Map(hits.map((hit) => [`${hit.file}:${hit.segments[0]!.offset}`, hit])).values()];
    if (uses.length === 0 && unique.length === 0) return;
    const documentOrder = new Map(this.referenceCatalogue().documents.map(({ file }, i) => [file, i]));
    const references = [
      ...this.kindUseSites(uses),
      ...unique.map((hit) => {
        // A tag use is positioned at its `#`, as at a modelled place; the inventory holds the name after it.
        const offset = hit.segments[0]!.offset;
        const at = this.document(hit.file).fullText[offset - 1] === '#' ? offset - 1 : offset;
        return { offset: at, reference: { ...this.unmodelledReference(hit), ...this.position(hit.file, at) } };
      }),
    ]
      .sort((a, b) => (documentOrder.get(a.reference.file) ?? 0) - (documentOrder.get(b.reference.file) ?? 0) || a.offset - b.offset)
      .map(({ reference }) => reference);
    throw new ReferencedRemovalError(
      'name',
      `${subject} cannot be removed while it is used: ${references.map((ref) => `${ref.role} at ${ref.file}:${ref.line}:${ref.column}`).join('; ')}`,
      references,
    );
  }

  private kindUseSites(uses: readonly KindPlace[], views = this.views, globals = this.globals) {
    return uses.map(place => ({
      offset: place.offset,
      reference: {
        ...this.position(place.file, place.offset), role: place.role, cascadable: false,
        ...this.viewAt(place.file, place.offset, views), ...this.globalAt(place.file, place.offset, globals),
      },
    }));
  }

  /** Write a kind or tag rename: the declaration's name token and the name of each place in `places`, one write per file. */
  private writeRename(declaration: { file: string; node: ReturnType<typeof specificationDeclarations>[number] }, places: readonly KindPlace[], newName: string): SpecificationWriteResult {
    const node = declaration.node as { kind?: { $cstNode?: CstNode }; tag?: { $cstNode?: CstNode } };
    const nameCst = GrammarUtils.findNodeForProperty((node.kind ?? node.tag)?.$cstNode, 'name');
    if (!nameCst) throw new Error('Internal error: a kind or tag declaration without a name position');
    const edits = new Map<string, TextEdit[]>([[declaration.file, [{ offset: nameCst.offset, end: nameCst.end, newText: newName }]]]);
    for (const place of places) {
      edits.set(place.file, [...(edits.get(place.file) ?? []), { offset: place.nameOffset, end: place.end, newText: newName }]);
    }
    return this.writeSpecification(edits, 'newName');
  }

  /** Write the removal of a declaration; the block that held it stays. */
  private writeRemoval(
    declaration: { file: string; node: ReturnType<typeof specificationDeclarations>[number] },
    keepLineComments = false,
  ): SpecificationWriteResult {
    const edits = this.declarationRemovalEdits(declaration, keepLineComments);
    return this.writeSpecification(new Map([[declaration.file, edits]]), 'name');
  }

  private declarationRemovalEdits(
    declaration: { file: string; node: ReturnType<typeof specificationDeclarations>[number] }, keepLineComments: boolean,
  ): TextEdit[] {
    const cst = declaration.node.$cstNode;
    if (!cst) throw new Error('Internal error: specification declaration without a position');
    return removalEditsForRanges(this.document(declaration.file).fullText, [cst], { keepLineComments });
  }

  /** The declarations of `name` of `type` in every loaded file, in load order. */
  private specificationDeclarations(type: SpecificationDeclarationType, name: string): Array<{ file: string; node: ReturnType<typeof specificationDeclarations>[number] }> {
    return [...this.documents].flatMap(([file, doc]) => specificationDeclarations(doc.ast, type, name).map((node) => ({ file, node })));
  }

  /** Throw on `field` when a loaded file declares `name` for `type` (LikeC4: `Duplicate … kind` / `Duplicate tag`, spike 01). */
  private rejectDeclaredName(type: SpecificationDeclarationType, name: string, field = 'name'): void {
    const declarations = this.specificationDeclarations(type, name);
    const [declared] = declarations;
    if (!declared) return;
    const palette = type === 'tag' || type === 'color';
    const subject = palette ? `a ${type}` : `${type === 'element' ? 'an' : 'a'} ${type} kind`;
    throw new InvalidWriteError(field, `${subject} '${name}' is already declared in '${declared.file}'`,
      palette ? this.paletteLocations(type, declarations) : undefined);
  }

  private paletteLocations(
    type: 'tag' | 'color', declarations: Array<{ file: string; node: ReturnType<typeof specificationDeclarations>[number] }>,
  ): RelatedConstruct[] {
    return declarations.map(({ file, node }) => ({
      ...this.position(file, (type === 'tag' ? node.tag : node.name)?.$cstNode?.offset ?? node.$cstNode?.offset ?? 0),
      construct: type === 'tag' ? 'tag-declaration' : 'color-declaration',
    }));
  }

  /**
   * Throw when setting, changing or removing the title of the relationship
   * kind `kind` would make an `extend a -> b` block start or stop applying
   * to a relationship of that kind written without a title: LikeC4 matches
   * the blocks by the effective title, which such a relationship takes from
   * its kind (D100).
   *
   * @throws {InvalidWriteError} on `title`, `related` listing the blocks
   */
  private rejectKindTitleChange(kind: string, newTitle: string): void {
    const blocks = this.workspace.extendRelationBlockList();
    const affected = new Set<(typeof blocks)[number]['block']>();
    for (const doc of this.documents.values()) {
      for (const relation of resolveRelations(doc.ast, this.workspace)) {
        if (!relation.resolved) continue;
        const identity = relationIdentity(relation);
        if (identity.kind !== kind || identity.title !== '') continue;
        const effective = this.workspace.effectiveIdentity(identity);
        const before = relationFingerprint(effective);
        const after = relationFingerprint({ ...effective, title: newTitle });
        for (const { key, block } of blocks) if ((key === before) !== (key === after)) affected.add(block);
      }
    }
    if (affected.size === 0) return;
    const related: RelatedConstruct[] = [...affected].map((block) => ({
      ...this.position(block.file ?? '', block.node.$cstNode?.offset ?? 0),
      construct: 'extend-block',
    }));
    throw new InvalidWriteError(
      'title',
      `the relationship kind '${kind}' gives its title to relationships written without one, and LikeC4 matches extend blocks by that title: ` +
        `the change would make ${related.map((r) => `the block at '${r.file}:${r.line}'`).join(', ')} start or stop applying`,
      related,
    );
  }

  /** Apply the edit groups of a specification write atomically; a refused edit is an `InvalidWriteError` on `field`. */
  private writeSpecification(edits: Map<string, TextEdit[]>, field: string, syntaxField = field, verify?: VerifyReferenceGeneration): SpecificationWriteResult {
    let changedFiles: string[] = [];
    refusedOn(syntaxField, () => {
      changedFiles = this.applyEditGroups(edits, field, undefined, verify);
    });
    return { changedFiles };
  }

  /**
   * Contribute tags, links and metadata to the element `fqn` through an
   * `extend <fqn> { … }` block (D71, lc4m-15.30 US-10).
   * With `opts.block` (CLI `--block`, batch `block`), merge into the first
   * extension of that target in the selected `model` block or append one
   * there. An optional `opts.file` must agree with the address.
   * Without an address, `opts.file` is required. Merge into the first match
   * in that file or append to its first `model` block, creating it if absent.
   * A merge adds new tags after existing tags and new links and metadata
   * keys at the end, without repeating a tag or link (FR-050). The
   * element's reads then include the contributions, merged as LikeC4 merges
   * them (kind defaults, declaration, then blocks in document order).
   *
   * Rejected, with nothing changed (`InvalidWriteError`):
   *  - on `fqn`: not an element declared in a loaded file (LikeC4 would not
   *    resolve the block);
   *  - on `file`: missing without an address, or not a loaded file;
   *  - on `block` or its fields: invalid address or conflicting file.
   *    Destination syntax errors use the supplied `file`, otherwise `block`;
   *  - on `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string): a faulty link;
   *  - on `tags[i]`, `metadata.<key>`: an undeclared tag, an invalid
   *    metadata value; a metadata key the element already
   *    has, in its declaration or in any `extend` block of any loaded file
   *    (D86: a second value would make LikeC4 read an array);
   *  - on `tags`: nothing to add — no tag, link or metadata key, or only
   *    tags and links the target block already has.
   *
   * @returns The changed files, and whether an existing block took the contributions.
   */
  addElementExtend(fqn: string, opts: AddElementExtendOpts): AddExtendResult {
    checkReferenceForm(fqn, 'fqn');
    if (!this.workspace.has(fqn)) {
      throw new InvalidWriteError('fqn', `no element '${fqn}' is declared in a loaded file (LikeC4 would not resolve the extend block)`);
    }
    const file = this.findFileContaining(fqn)!;
    this.requireEditable(file, 'fqn');
    const destination = this.modelExtensionDestination(opts);
    this.checkContributions(opts);
    const declared = buildFqnIndex(this.document(file).ast).get(fqn)?.node.body;
    this.rejectPresentMetadata(opts.metadata, [declared, ...this.workspace.extendBlocks(fqn).map((block) => block.node.body)], `the element '${fqn}'`);
    const target = this.workspace.extendBlocks(fqn).find(destination.matches);
    return this.writeExtend(destination, opts, target, (indent, contributions) => generateElementExtend(indent, fqn, contributions));
  }

  /** Replace the supplied decorations of one authored element extension. */
  updateElementExtend(selector: ElementExtendSelector, patch: ExtendContributionPatch): { changedFiles: string[] } {
    checkExtendContributionPatch(patch);
    return this.writeAuthoredExtendPatch(this.selectElementExtension(selector), patch);
  }

  /** Remove one element extension and its contents if all surviving references retain their bindings. */
  removeElementExtend(selector: ElementExtendSelector): { changedFiles: string[] } {
    const selected = this.selectElementExtension(selector);
    const { block, doc, address: { file } } = selected;
    const range = block.node.$cstNode!;
    const cut = { file, range };
    const owned = new Set<string>();
    forEachElementDeclaration(doc.ast, (node, fqn) => {
      const position = node.$cstNode;
      if (position && within(range, position.offset, position.end)) owned.add(fqn);
    });
    const dependencies = authoredCutDependents(this.referenceCatalogue(), cut, owned);
    if (dependencies.length > 0) {
      throw new ReferencedRemovalError('fqn', 'the selected extension owns declarations used by surviving references',
        dependencies.map(entry => this.removalReference(entry, false)));
    }
    if (owned.size > 0) {
      this.rejectAffectedNames(new Set([...owned].map(fqn => fqn.slice(fqn.lastIndexOf('.') + 1))), 'fqn', 'removing the selected extension');
    }
    const edits = [buildRemovalEdit(doc.fullText, range.offset, range.end)];
    const verify = this.verifyRemovedRelationshipMatches(file, range, owned, edits);
    return {
      changedFiles: this.applyAuthoredExtendEdits(new Map([[file, edits]]), 'fqn', verify, {
        removed: [cut],
        checksUnresolvedReceivers: owned.size > 0,
      }),
    };
  }

  /** Replace the supplied decorations of one authored relationship extension. */
  updateRelationshipExtend(selector: RelationshipExtendSelector, patch: ExtendContributionPatch): { changedFiles: string[] } {
    checkExtendContributionPatch(patch);
    return this.writeAuthoredExtendPatch(this.selectRelationshipExtension(selector), patch);
  }

  /** Remove one authored relationship extension, with consent when several relationships receive it. */
  removeRelationshipExtend(selector: RelationshipExtendSelector): { changedFiles: string[] } {
    const { block, address: { file }, doc } = this.selectRelationshipExtension(selector);
    const range = block.node.$cstNode!;
    const edits = [buildRemovalEdit(doc.fullText, range.offset, range.end)];
    return { changedFiles: this.applyAuthoredExtendEdits(new Map([[file, edits]]), 'source', undefined, { removed: [{ file, range }] }) };
  }

  private selectElementExtension(selector: ElementExtendSelector) {
    checkExtendAddress(selector, '');
    return selectAuthoredElementExtend(this.workspace, this.documents, this.editableFiles, selector.fqn, selector, 'fqn', '');
  }

  /**
   * The authored element extension `selector` addresses, as a read selects
   * it: also in a read-only file or one with syntax errors, without the
   * body's insertion points (lc4m-15.79 D6).
   */
  private readElementExtension(selector: ElementExtendSelector) {
    checkExtendAddress(selector, '');
    return authoredElementExtendBlock(this.workspace, this.documents, undefined, selector.fqn, selector, 'fqn', '', { usable: false });
  }

  /**
   * The authored relationship extension `selector` addresses, with the
   * relationships it applies to.  A read (`writes: false`) also takes it from
   * a read-only file or one with syntax errors, without the body's insertion
   * points, and needs no `shared` consent (lc4m-15.79 D6).
   */
  private selectRelationshipExtension(selector: RelationshipExtendSelector, writes?: true):
    SelectedAuthoredExtend<AuthoredRelationshipMember> & { recipients: readonly AuthoredRelationshipMember[] };
  private selectRelationshipExtension(selector: RelationshipExtendSelector, writes: false):
    AuthoredExtendBlock<AuthoredRelationshipMember> & { recipients: readonly AuthoredRelationshipMember[] };
  private selectRelationshipExtension(selector: RelationshipExtendSelector, writes = true) {
    checkRelationshipExtendSelector(selector);
    const doc = authoredExtendDocument(selector, this.documents, writes ? this.editableFiles : undefined, '', { usable: writes });
    const relationship = this.selectRelationship(selector);
    const index = this.authoredRelationshipIndex();
    const found = index.extensions(relationship.file, relationship.relation.node as object, selector.file);
    if (!found.complete) {
      throw new AuthoredExtendError('source', 'indeterminate-extend-set', 'the set of contributing extensions cannot be established', found.related);
    }
    assertEffectiveRelationshipExtensions(this.workspace, relationship.relation, found.members, selector.file);
    if (found.members.length === 0) {
      throw new AuthoredExtendError('source', 'no-applicable-extend', 'no authored extension applies to the selected relationship in ' + JSON.stringify(selector.file),
        [{ ...positionOf(relationship), construct: 'relationship' }]);
    }
    const selection = writes
      ? selectAuthoredExtend(found.members, selector, doc, 'source', '')
      : selectAuthoredExtendBlock(found.members, selector, doc, 'source', '');
    const recipients = index.recipients(selector.file, selection.block.node);
    if (!recipients.complete) {
      throw new AuthoredExtendError('source', 'indeterminate-extend-set', 'the set of relationships receiving this extension cannot be established', recipients.related);
    }
    const key = relationFingerprint(this.workspace.effectiveIdentity(relationIdentity(relationship.relation)));
    const effectiveRecipients: RelatedConstruct[] = [
      { ...positionOf(relationship), construct: 'relationship' },
      ...this.relationshipsAtIdentity(key, relationship.relation.node),
    ];
    const provenRecipients = recipients.members.map(authoredRelationshipLocation);
    const positionKey = ({ file, line, column }: RelatedConstruct) => JSON.stringify([file, line, column]);
    const provenPositions = new Set(provenRecipients.map(positionKey));
    if (effectiveRecipients.length !== provenRecipients.length || effectiveRecipients.some(at => !provenPositions.has(positionKey(at)))) {
      throw new AuthoredExtendError('source', 'indeterminate-extend-set',
        'the effective recipients do not agree with the proven physical relationships', effectiveRecipients);
    }
    if (writes && effectiveRecipients.length > 1 && selector.shared !== true) {
      throw new InvalidWriteError('shared', 'the selected extension contributes to several relationships. Pass shared: true to edit it',
        provenRecipients);
    }
    return { ...selection, recipients: recipients.members };
  }

  private writeAuthoredExtendPatch(
    selection: Parameters<typeof patchAuthoredExtend>[0], patch: ExtendContributionPatch,
  ): { changedFiles: string[] } {
    checkTags(patch.tags, this.workspace);
    const edits = patchAuthoredExtend(selection, patch);
    const changedFiles = edits.length === 0 ? [] : refusedOn('file', () =>
      this.applyEditGroups(new Map([[selection.address.file, edits]])));
    return { changedFiles };
  }

  private verifyRemovedRelationshipMatches(
    file: string, range: TextRange, owned: ReadonlySet<string>, edits: readonly TextEdit[],
  ): VerifyReferenceGeneration | undefined {
    const before = this.authoredRelationshipIndex();
    const affected = before.extensionsAffectedByRemoval(file, range, owned).map(block => {
      const recipients = before.recipients(block.file, block.node);
      if (!recipients.complete) {
        throw new AuthoredExtendError('fqn', 'indeterminate-extend-set', 'cannot establish the current receivers of an affected extension', recipients.related);
      }
      return { block, hadMatches: recipients.members.length > 0 };
    });
    if (affected.length === 0) return undefined;
    const carry = carryLocations(new Map([[file, copiedFileRanges(this.document(file).fullText, edits)]]), true);
    return (_snapshot, _catalogue, documents, workspace) => {
      const after = this.authoredRelationshipIndex(workspace, documents);
      for (const { block, hadMatches } of affected) {
        const range = block.node.$cstNode;
        const at = range && carry({ file: block.file, range });
        const surviving = at && after.extensionAt(at.file, at.range);
        const old = authoredRelationshipLocation(block);
        if (!surviving) {
          throw new AuthoredExtendError('fqn', 'indeterminate-extend-set', 'cannot locate an affected surviving extension', [old]);
        }
        const recipients = after.recipients(surviving.file, surviving.node);
        if (!recipients.complete) {
          throw new AuthoredExtendError('fqn', 'indeterminate-extend-set', 'cannot establish the staged receivers of an affected extension',
            [old, ...recipients.related]);
        }
        if (hadMatches !== (recipients.members.length > 0)) {
          throw new ReferencedRemovalError('fqn',
            hadMatches ? 'a surviving relationship extension would lose its last receiver' : 'a surviving relationship extension would gain a receiver',
            [{ file: old.file, line: old.line, column: old.column, role: 'extend-relationship-endpoint', cascadable: false }]);
        }
      }
    };
  }

  /**
   * Contribute tags, links and metadata to the model relationship
   * `selector` addresses (the selector of {@link updateRelationship})
   * through an `extend a -> b { … }` block (D103, lc4m-15.30 US-10).
   * The block's identity is the relationship's: its
   * endpoints as spelled in the destination file, its kind, direction, and own title.
   * A new block defaults to brackets and accepts `kindForm: 'dot'` for a
   * directed relationship of a declared kind. With `opts.block` (CLI `--block`,
   * batch `block`), merge into the first match inside the selected `model`
   * block or append a new extension there. An optional `opts.file` must agree.
   * Without an address, `opts.file` is required. Merge into its first match
   * or append to its first `model` block, creating it if absent (FR-050).
   *
   * LikeC4 applies a block to every relationship of its identity, so an
   * identity other relationships share is rejected unless `shared` is set
   * (D72); with `shared` the block applies to all of them.
   *
   * Rejected, with nothing changed (`InvalidWriteError`):
   *  - on `source` / `position`: no relationship matches; on `source`, a
   *    {@link RelationshipAmbiguityError} when several do;
   *  - on `source`: the relationship has no title of its own but its kind
   *    declares one (D82: LikeC4 1.60.0 ignores a block without that title
   *    and warns about one with it);
   *  - on `source` / `target`: a new block in a bound project cannot spell
   *    the corresponding endpoint at its destination;
   *  - on `shared`: other relationships share the identity and `shared` is
   *    not set; `related` lists them (`construct: 'relationship'`);
   *  - on `file`, `block` or its fields, `tags[i]`, `links`, `links[i].url`, `links[i].label`, `metadata.<key>`, `tags`: as
   *    {@link addElementExtend}, the metadata keys being those of the
   *    relationship, of the other relationships of its identity (with
   *    `shared`, the block applies to them too) and of every block applying
   *    to them.
   *
   * @returns The changed files, and whether an existing block took the contributions.
   */
  addRelationshipExtend(selector: RelationshipSelector, opts: AddRelationshipExtendOpts): AddExtendResult {
    if (opts.kindForm !== undefined && opts.kindForm !== 'bracket' && opts.kindForm !== 'dot') {
      throw new InvalidWriteError('kindForm', `${JSON.stringify(opts.kindForm)} is not 'bracket' or 'dot'`);
    }
    const selected = this.selectRelationship(selector);
    const own = relationIdentity(selected.relation);
    const identity = this.workspace.effectiveIdentity(own);
    const dot = opts.kindForm === 'dot';
    if (dot && (identity.kind === undefined || identity.isBidirectional)) {
      throw new InvalidWriteError('kindForm', 'the dot form needs a directed relationship of a declared kind');
    }
    this.requireEditable(selected.file, 'source');
    const destination = this.modelExtensionDestination(opts);
    const { file, addressed } = destination;
    this.checkContributions(opts);
    if (!dot && own.title === '' && identity.title !== '') {
      throw new InvalidWriteError(
        'source',
        `the relationship's only title is '${identity.title}', the default of its kind '${own.kind}': LikeC4 1.60.0 ignores an extend block ` +
          `without that title and warns about one with it`,
      );
    }
    const key = relationFingerprint(identity);
    const blocks = this.workspace.extendRelationBlocks(own);
    const candidate = blocks.find(destination.matches);
    // The fingerprint alone cannot distinguish same-named physical endpoints.
    const proveReceivers = dot || (!!addressed && !!candidate);
    const others: RelatedConstruct[] = [];
    const otherBodies: unknown[] = [];
    const expected = proveReceivers ? [this.requireRelationshipSite(selected.file, selected.relation.node, 'source')] : [];
    for (const [file, doc] of this.documents) {
      for (const relation of resolveRelations(doc.ast, this.workspace)) {
        if (relation.node === selected.relation.node || !relation.resolved) continue;
        if (relationFingerprint(this.workspace.effectiveIdentity(relationIdentity(relation))) !== key) continue;
        others.push({ ...positionOf({ file, relation }), construct: 'relationship' });
        otherBodies.push((relation.node as { body?: unknown }).body);
        if (proveReceivers) expected.push(this.requireRelationshipSite(file, relation.node, 'source'));
      }
    }
    if (others.length > 0 && opts.shared !== true) {
      throw new InvalidWriteError(
        'shared',
        `LikeC4 would apply the block to every relationship of this identity, also ${others.map((r) => `${r.file}:${r.line}:${r.column}`).join(', ')}; ` +
          `pass shared to accept that`,
        others,
      );
    }
    const relationBody = (selected.relation.node as { body?: unknown }).body;
    // With `shared`, the block also applies to the other relationships of the identity: their keys count too (D86).
    this.rejectPresentMetadata(opts.metadata, [relationBody, ...otherBodies, ...blocks.map((block) => block.node.body)], 'the relationship');
    let target: { node: object } | undefined = candidate;
    let originalBlock: ReferenceLocation | undefined;
    if (proveReceivers) {
      const proof = this.authoredRelationshipIndex().extensions(selected.file, selected.relation.node as object, file);
      if (!proof.complete) {
        throw new InvalidWriteError('source', 'cannot establish the authored relationship extension in the destination', proof.related);
      }
      target = proof.members.find(destination.matches);
      if (target) originalBlock = this.requireRelationshipSite(file, target.node, 'source');
    }
    // The kind is written only when LikeC4 resolves it; an undeclared kind is no kind in the identity.
    return this.writeExtend(destination, opts, target, (indent, contributions) => {
      if (!this.boundProject && !dot && !addressed) return generateRelationExtend(indent, identity, contributions);
      if (!selected.relation.resolved) {
        const field = !dot && selected.relation.linkedTarget === undefined ? 'target' : 'source';
        throw new InvalidWriteError(field, 'the selected relationship has an unresolved endpoint');
      }

      const resolver = new DocumentReferenceResolver(this.document(file).ast, this.workspace);
      const position = { model: addressed?.index ?? 0 };
      const spelling = (fqn: string, field: 'source' | 'target', originalNode: object | undefined): string => {
        const visible = resolver.resolveInput(fqn, position);
        const original = this.workspace.declarationName(fqn, originalNode) ?? this.workspace.declarationName(fqn);
        const writtenNode = visible && resolver.bindingAt(visible.spelling, position)?.node;
        const written = this.workspace.declarationName(fqn, writtenNode) ?? this.workspace.declarationName(fqn);
        if (!visible || visible.fqn !== fqn || !original || !sameReferenceLocation(original, written, location => location)) {
          throw new InvalidWriteError(dot ? 'source' : field, `no spelling of '${fqn}' resolves to the same element in '${file}'`);
        }
        return visible.spelling;
      };
      const source = spelling(identity.sourceFqn, 'source', selected.relation.linkedSourceNode);
      const targetText = spelling(identity.targetFqn, 'target', selected.relation.linkedTargetNode);
      const title = identity.title === '' ? undefined : extensionTitleLiteral(identity.title);
      if (title && relationFingerprint({ ...identity, title: title.decoded }) !== key) {
        throw new InvalidWriteError('label', 'the written title would identify a different relationship');
      }
      return generateRelationExtend(indent, identity, contributions, { source, target: targetText, titleLiteral: title?.literal }, opts.kindForm);
    }, proveReceivers ? this.verifyRelationshipExtension(file, expected, originalBlock, 'source', true) : undefined);
  }

  private requireRelationshipSite(file: string, node: unknown, field: string): ReferenceLocation {
    const site = relationshipSite(file, node as Parameters<typeof relationshipSite>[1]);
    if (!site) throw new InvalidWriteError(field, `cannot locate the authored relationship in '${file}'`);
    return site;
  }

  private verifyRelationshipExtension(
    file: string, expected: readonly ReferenceLocation[], original: ReferenceLocation | undefined, field: string,
    requireContribution: boolean,
  ): VerifyProjectEdit {
    return (project, current, prospective, before, after, carry) => {
      if (!prospective.has(file)) return;
      const old = this.authoredRelationshipIndex(before, current);
      const next = this.authoredRelationshipIndex(after, prospective);
      const oldBlocks = old.extensionsInFile(file);
      const blocks = next.extensionsInFile(file);
      const site = (member: AuthoredRelationshipMember) => relationshipSite(member.file, member.node);
      const paired = (previous: ReferenceLocation | undefined, member: AuthoredRelationshipMember) =>
        previous !== undefined && sameReferenceLocation(previous, site(member), carry);
      const matches = original
        ? blocks.filter(block => paired(original, block))
        : blocks.filter(block => !oldBlocks.some(previous => paired(site(previous), block)));
      const intended = expected.filter(receiver => prospective.has(receiver.file));
      const hasExactly = (members: readonly AuthoredRelationshipMember[]) => members.length === intended.length &&
        intended.every(receiver => members.filter(member => paired(receiver, member)).length === 1);
      const block = matches.length === 1 ? matches[0] : undefined;
      const fail = () => new InvalidWriteError(field,
        `cannot prove that the relationship extension in '${file}' applies to exactly the intended declarations in project '${project}'`,
        block ? [authoredRelationshipLocation(block)] : []);
      if (!block || (requireContribution && intended.length === 0)) throw fail();
      if (!requireContribution && original) {
        const previous = oldBlocks.find(member => sameReferenceLocation(original, site(member), location => location));
        const recipients = previous && old.recipients(file, previous.node);
        const originalRecipients = expected.filter(receiver => current.has(receiver.file));
        if (!recipients?.complete || recipients.members.length !== originalRecipients.length ||
            !originalRecipients.every(receiver => recipients.members.some(member => sameReferenceLocation(receiver, site(member), location => location)))) {
          throw fail();
        }
      }
      const authored = next.recipients(file, block.node);
      if (!authored.complete || !hasExactly(authored.members)) throw fail();
      const built = next.nativeApplicability(block);
      if (built.warning || (requireContribution && !built.contributes) ||
          (built.contributes && !hasExactly(built.receivers))) throw fail();
    };
  }

  private modelExtensionDestination(opts: { file?: string; block?: BlockAddress }) {
    const addressed = opts.block === undefined ? undefined : checkPlacementAddress('model', opts.block,
      { file: opts.file }, this.documents, this.editableScope());
    const file = addressed?.file ?? opts.file;
    if (file === undefined) throw new InvalidWriteError('file', 'the file of the extend block is required (one of the loaded files)');
    if (!addressed) checkFile(file, this.editableFiles ?? this.sources.keys());
    const matches = (candidate: { file?: string; node: object }) =>
      candidate.file === file && (!addressed || (candidate.node as { $container?: object }).$container === addressed.node);
    return { file, addressed, matches, fileGiven: opts.file !== undefined };
  }

  /** Throw on the field of a contribution LikeC4 would not accept (tags, links, metadata values). */
  private checkContributions(contributions: ExtendContributions): void {
    checkTags(contributions.tags, this.workspace);
    checkLinks(contributions.links);
    checkMetadata(contributions.metadata);
  }

  /**
   * Throw on `metadata.<key>` for the first key of `metadata` that one of
   * `bodies` (a declaration body and the bodies of `extend` blocks) already
   * declares (D86).
   */
  private rejectPresentMetadata(metadata: Record<string, unknown> | undefined, bodies: readonly unknown[], owner: string): void {
    for (const key of Object.keys(metadata ?? {})) {
      if (bodies.some((body) => body !== undefined && Object.hasOwn(readDeclared(body).metadata ?? {}, key))) {
        throw new InvalidWriteError(
          `metadata.${key}`,
          `${owner} already has the metadata key '${key}'; a second value would make LikeC4 read an array (change it with an update instead)`,
        );
      }
    }
  }

  /**
   * Write the contributions of an `extend` block in `file`: merged into
   * `target`, a block of that file (FR-050), or as a new block made by
   * `generate` in the file's first `model` block (created when absent).
   *
   * @throws {InvalidWriteError} on `tags` when there is nothing to add
   */
  private writeExtend(
    destination: ReturnType<LikeC4Mutator['modelExtensionDestination']>,
    contributions: ExtendContributions,
    target: { node: object } | undefined,
    generate: (indent: string, contributions: ExtendContributions) => string,
    verifyProjects?: VerifyProjectEdit,
  ): AddExtendResult {
    const { file, addressed, fileGiven } = destination;
    const added = newContributions(target ? readDeclared((target.node as { body?: unknown }).body) : undefined, contributions);
    if (!contributesAnything(added)) {
      throw new InvalidWriteError('tags', 'nothing to add: no tag, link or metadata key the extend block does not already have');
    }
    const doc = this.document(file);
    if (addressed) this.checkDestinationSyntax(file, fileGiven);
    const edits = target
      ? mergeIntoExtendEdits(target.node as Parameters<typeof mergeIntoExtendEdits>[0], doc, added)
      : [blockInsertEdit('model', doc, addressed ? addressedPlacement('model', addressed) : chooseBlockPlacement('model', this.editableDocuments(), file), (indent) => generate(indent, added))];
    const groups = new Map([[file, edits]]);
    const changedFiles = verifyProjects
      ? refusedOn(destinationField(!!addressed, fileGiven, 'source'), () => this.applyEditGroups(groups, 'source', undefined, undefined, undefined, undefined, verifyProjects))
      : this.writeSpecification(groups, 'file', destinationField(!!addressed, fileGiven, 'file')).changedFiles;
    return { changedFiles, merged: target !== undefined };
  }

  /**
   * Add a new relationship (lc4m-15.30 US-5, US-8).
   *
   * Placement (`opts.placement`):
   *  - `top` (default): at model level, written `source <connector> target`
   *    with `source` and `target` as given, at the end of the first `model`
   *    block of `opts.file`, else of the default file (FR-021, D62): the
   *    first file, in LikeC4's document order, with a `model` block — else a
   *    new `model` block at the end of the first file.  Created when the
   *    chosen file has none.
   *  - `nested`: inside the body of the source element's declaration
   *    (created when absent, keeping the declaration's form), without a
   *    source (`-> target`, D68).  The target is written in the shortest
   *    form that resolves there to the requested element: its name, else a
   *    longer tail of its FQN, else the FQN (FR-011).
   *
   * The connector: `->`; `<->` with `bidirectional`; `-[kind]->` /
   * `-[kind]<->` with a `kind`; `.kind` with `kindForm: 'dot'` (D68).  The
   * endpoints are resolved as LikeC4 links them from the first `model`
   * block of the chosen (top) or default (nested) file.
   *
   * Rejected, with nothing changed (`InvalidWriteError`):
   *  - on `source` / `target`: not a reference, or one that does not resolve
   *    to an element; on `target`: the source itself, its parent or child;
   *    for `nested`, no tail of the target's FQN resolving to it in the
   *    source's body;
   *  - on `kind`: a relationship kind no specification declares;
   *  - on `kindForm`: not `bracket` or `dot`, the dot form without a kind or
   *    with `bidirectional` (the grammar has no such connector);
   *  - on `placement`: not `top` or `nested`;
   *  - on `file`: a file that is not loaded, or a `file` with `nested`
   *    (the source's declaration decides the file);
   *  - on `tags[i]` / `style.*`: an undeclared tag, an invalid style value;
   *  - on `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string): a faulty link;
   *  - on `file` (top level) or `source` (nested, the source's declaration
   *    decides the file): an edit the edited file would not parse, as when
   *    it already has a syntax error;
   *  - on `shared`: without `shared`, an `extend a -> b` block exists whose
   *    identity — endpoints, kind, title, direction — the new relationship
   *    would have: it would silently take the block's values (D83).
   *    `related` lists the blocks (`construct: 'extend-block'`).  With
   *    `shared: true` the relationship is written and the blocks apply.
   *
   * @param source - Source element identifier
   * @param target - Target element identifier
   * @param label  - Optional relationship label
   * @param opts   - Optional property bag
   * An optional `block` (CLI `--block`, batch `block`) selects a top-level model
   * block and its scope. A parent, extension or conflicting file fails on `block`.
   * Address errors name the offending field. Destination failures use a supplied
   * `file`, otherwise `block`. Moving to the current top-level block changes no files.
   */
  addRelationship(
    source: string,
    target: string,
    label?: TextInput,
    opts?: RelationshipPlacements & {
      description?: TextInput;
      technology?: TextInput;
      tags?: string[];
      links?: Array<{ url: string; label?: string }>;
      metadata?: MetadataInput;
      style?: RelationshipStyle;
      /** A declared relationship kind */
      kind?: string;
      /** How `kind` is written: `-[kind]->` (`bracket`, default) or `.kind` (`dot`) */
      kindForm?: 'bracket' | 'dot';
      /** Written `<->` */
      bidirectional?: boolean;
      /** `top` (default) or `nested` in the source's declaration body */
      placement?: 'top' | 'nested';
      /** The loaded file of a `top` relationship (FR-021 default when absent) */
      file?: string;
      /** Choose the top-level model scope of both endpoints. */
      block?: BlockAddress;
      /** Put an implicit-source relationship in this authored extension of its source element. */
      extend?: ExtendAddress;
      /** Accept that an existing `extend a -> b` block of the same identity applies to the new relationship (D83) */
      shared?: boolean;
    },
  ): void {
    checkRelationshipPlacements(label, opts ?? {});
    const address = opts?.extend;
    if (address !== undefined) checkRelationshipExtendPlacement(address, source, target, opts?.placement, opts?.file);
    else {
      checkReferenceInput(source, 'source');
      checkReferenceInput(target, 'target');
    }
    checkMetadata(opts?.metadata);
    const placementKind = opts?.placement ?? (address === undefined ? 'top' : 'nested');
    if (placementKind !== 'top' && placementKind !== 'nested') {
      throw new InvalidWriteError('placement', `${JSON.stringify(placementKind)} is not 'top' or 'nested'`);
    }
    if (opts?.kindForm !== undefined && opts.kindForm !== 'bracket' && opts.kindForm !== 'dot') {
      throw new InvalidWriteError('kindForm', `${JSON.stringify(opts.kindForm)} is not 'bracket' or 'dot'`);
    }
    if (opts?.kind !== undefined) checkKind(opts.kind, 'relationship', this.workspace);
    if (opts?.kindForm === 'dot' && opts.kind === undefined) {
      throw new InvalidWriteError('kindForm', "the dot form '.kind' needs a kind");
    }
    if (opts?.kindForm === 'dot' && opts.bidirectional) {
      throw new InvalidWriteError('kindForm', "LikeC4's grammar has no bidirectional dot connector: write it as '-[kind]<->' (kindForm 'bracket')");
    }
    if (placementKind === 'nested' && opts?.file !== undefined) {
      throw new InvalidWriteError('file', "'file' is accepted for a top-level relationship only; a nested one goes into the file of its source's declaration");
    }
    checkTags(opts?.tags, this.workspace);
    checkLinks(opts?.links);
    checkStyle(opts?.style, 'relationship', this.workspace);
    const addressed = opts?.block === undefined ? undefined : checkPlacementAddress('model', opts.block,
      { file: opts.file, nested: placementKind === 'nested' || address !== undefined }, this.documents, this.editableScope());
    const { placement: _placement, file: _file, shared: _shared, extend: _extend, block: _block, ...written } = opts ?? {};
    if (address !== undefined) {
      const selected = selectAuthoredElementExtend(this.workspace, this.documents, this.editableFiles, source, address, 'source', 'extend');
      this.addImplicitRelationshipInExtend(source, target, label, written, selected, opts?.shared === true);
      return;
    }
    // `file`, else the default file (FR-021, D62): its first `model` block, else a new one.
    const placement = addressed ? addressedPlacement('model', addressed) : placementKind === 'top'
      ? chooseBlockPlacement('model', this.editableDocuments(), opts?.file)
      : chooseBlockPlacement('model', this.documents, undefined);
    const filename = placement.file;
    const doc = this.document(filename);
    // The endpoints link from the top level of the chosen model block, as LikeC4 links them.
    const sourceRef = this.resolveWritten(doc, filename, source, 'source', { model: addressed?.index ?? 0 });
    const sourceFqn = sourceRef.fqn;
    const sourceFile = placementKind === 'nested' ? this.findFileContaining(sourceFqn) : filename;
    if (sourceFile === null) throw new InvalidWriteError('source', 'a nested relationship needs a local source declaration');
    const sourceDoc = this.document(sourceFile);
    const sourceNode = placementKind === 'nested' ? buildFqnIndex(sourceDoc.ast).get(sourceFqn)?.node : undefined;
    if (placementKind === 'nested') this.requireEditable(sourceFile, 'source');
    const resolver = new DocumentReferenceResolver(sourceDoc.ast, this.workspace);
    const targetRef = sourceNode && this.boundProject
      ? resolver.resolveInputInModel(target, sourceNode)
      : this.resolveWritten(doc, filename, target, 'target', { model: addressed?.index ?? 0 });
    if (!targetRef) throw new InvalidWriteError('target', `'${target}' does not resolve inside the body of '${sourceFqn}'`);
    const targetFqn = targetRef.fqn;
    // LikeC4 rejects a relationship between an element and itself or one of
    // its ancestors / descendants: `Invalid parent-child relationship`
    // (language-server `relationChecks`, `isSameHierarchy` of the resolved
    // endpoints).
    if (isSameHierarchy(sourceFqn, targetFqn)) {
      throw new InvalidWriteError(
        'target',
        sourceFqn === targetFqn
          ? `'${target}' resolves to the source '${sourceFqn}' itself: LikeC4 rejects a relationship of an element with itself`
          : `'${source}' (${sourceFqn}) and '${target}' (${targetFqn}) are parent and child: LikeC4 rejects such a relationship`,
      );
    }
    if (placementKind === 'top') {
      if (!opts?.shared) this.rejectExtendedIdentity(sourceFqn, targetFqn, this.newRelationTitle(doc, label), opts?.kind, opts?.bidirectional === true);
      if (addressed) this.checkDestinationSyntax(filename, opts?.file !== undefined);
      refusedOn(destinationField(!!addressed, opts?.file !== undefined, 'file'), () => this.applyEdit(filename, addRelationshipEdit(doc, sourceRef.spelling, targetRef.spelling, label, written, placement)));
      return;
    }
    if (!sourceNode) throw new Error(`Internal error: no declaration of '${sourceFqn}'`);
    const segments = targetFqn.split('.');
    const text = splitImportedFqn(targetFqn) ? targetRef.spelling : segments
      .map((_, i) => segments.slice(segments.length - 1 - i).join('.'))
      .find((candidate) => resolver.resolveInModel(candidate, sourceNode) === targetFqn);
    if (text === undefined) {
      throw new InvalidWriteError('target', `no form of '${targetFqn}' resolves to it inside the body of '${sourceFqn}'`);
    }
    if (!opts?.shared) this.rejectExtendedIdentity(sourceFqn, targetFqn, this.newRelationTitle(sourceDoc, label), opts?.kind, opts?.bidirectional === true);
    const inserts = BodyInsertions.forDeclaration(sourceNode, sourceDoc.fullText, getNodeIndent(sourceNode, sourceDoc.fullText));
    inserts.append(generateRelationship({ indent: inserts.innerIndent, source: '', target: text, label, ...written }, lineEndingOf(sourceDoc.fullText)) + '\n');
    const [edit] = inserts.apply([]);
    if (!edit) throw new Error('Internal error: no edit for the nested relationship');
    refusedOn('source', () => this.applyEdit(sourceFile, edit));
  }

  private addImplicitRelationshipInExtend(
    source: string,
    target: string,
    label: TextInput | undefined,
    written: Omit<Parameters<typeof generateRelationship>[0], 'indent' | 'source' | 'target' | 'label'>,
    selected: SelectedAuthoredExtend<ReturnType<WorkspaceIndex['extendBlocks']>[number]>,
    shared: boolean,
  ): void {
    const { doc, inserts, address, block } = selected;
    const { file, occurrence } = address;
    const resolver = new DocumentReferenceResolver(doc.ast, this.workspace);
    const input = resolver.resolveInputInModel(target, block.node);
    const binding = input && resolver.resolveInModelBinding(input.spelling, block.node);
    const initialTarget = binding && this.workspace.declarationName(binding.fqn, binding.node);
    if (!input || !binding || !initialTarget || !this.workspace.declarationName(binding.fqn)) {
      throw new InvalidWriteError('target', 'the target has no unique visible declaration in the selected extension');
    }
    if (isSameHierarchy(source, binding.fqn)) {
      throw new InvalidWriteError('target', 'the target must be outside the source element and its ancestor or descendant path');
    }
    const initialSource = this.workspace.declarationName(source)!;
    const eol = lineEndingOf(doc.fullText);
    inserts.append(generateRelationship({ indent: inserts.innerIndent, source: '', target: input.spelling, label, ...written }, eol) + '\n');
    const edits = inserts.apply([]);
    const carry = carryLocations(new Map([[file, copiedFileRanges(doc.fullText, edits)]]), true);
    this.applyAuthoredExtendEdits(new Map([[file, edits]]), 'source', (_snapshot, _catalogue, documents, workspace) => {
      const extension = extendOccurrences(workspace.extendBlocks(source)).find(candidate =>
        candidate.address?.file === file && candidate.address.occurrence === occurrence);
      const node = extension?.block.node.body?.elements?.at(-1);
      const stagedDoc = documents.get(file)!;
      const relation = resolveRelations(stagedDoc.ast, workspace).find(rel => rel.node === node);
      const owner = workspace.declarationName(source);
      if (!relation || relation.linkedSource !== undefined || relation.sourceFqn !== source ||
          !sameReferenceLocation(initialSource, owner, carry)) {
        throw new InvalidWriteError('source', 'the staged statement does not have the selected authored source');
      }
      const target = workspace.declarationName(relation.targetFqn, relation.linkedTargetNode);
      if (!relation.resolved || relation.targetFqn !== binding.fqn || !sameReferenceLocation(initialTarget, target, carry)) {
        throw new InvalidWriteError('target', 'the staged statement would bind a different target');
      }
      const proof = this.authoredRelationshipIndex(workspace, documents).extensions(file, node!);
      if (!proof.complete) {
        throw new AuthoredExtendError('source', 'indeterminate-extend-set', 'the set of contributing extensions cannot be established', proof.related);
      }
      assertEffectiveRelationshipExtensions(workspace, relation, proof.members);
      if (!shared && proof.members.length > 0) {
        const related = proof.members.map(authoredRelationshipLocation);
        throw new InvalidWriteError('shared', 'the new relationship inherits the extensions at ' +
          related.map(at => at.file + ':' + at.line + ':' + at.column).join(', ') + '; pass shared: true to accept them', related);
      }
    });
  }

  private authoredRelationshipIndex(workspace = this.workspace, documents: ReadonlyMap<string, ParsedDocument> = this.documents) {
    return new AuthoredRelationshipIndex(workspace, documents, doc => new DocumentReferenceResolver(doc.ast, workspace));
  }

  private newRelationTitle(doc: ParsedDocument, label: TextInput | undefined): string {
    if (label === undefined) return '';
    const lineEnding = lineEndingOf(doc.fullText);
    const relation = generateRelationship({ indent: '  ', source: 'a', target: 'b', label }, lineEnding);
    const candidate = refusedOn('label', () => this.parseEdited('relationship', `model {\n${relation}\n}`));
    return relationTitle(candidate.ast.models[0].elements[0]);
  }

  /**
   * Throw when an `extend a -> b` block exists with the identity a new
   * relationship would have — endpoints, kind, title (its kind's title when
   * it has none), direction — so it would silently take the block's values
   * (D83).
   *
   * @throws {InvalidWriteError} on `shared`, `related` listing the blocks
   */
  private rejectExtendedIdentity(sourceFqn: string, targetFqn: string, title: string, kind: string | undefined, bidirectional: boolean): void {
    const blocks = this.workspace.extendRelationBlocks({
      sourceFqn,
      targetFqn,
      ...(kind !== undefined && { kind }),
      title,
      isBidirectional: bidirectional,
    });
    if (blocks.length === 0) return;
    const related: RelatedConstruct[] = blocks.map((block) => ({
      ...this.position(block.file ?? '', block.node.$cstNode?.offset ?? 0),
      construct: 'extend-block',
    }));
    throw new InvalidWriteError(
      'shared',
      `the new relationship would have the identity of the extend blocks ${related.map((r) => `at '${r.file}:${r.line}:${r.column}'`).join(', ')}, ` +
        `and LikeC4 would apply their tags, links and metadata to it: pass 'shared: true' to accept that`,
      related,
    );
  }

  /**
   * Update fields on an existing relationship.
   *
   * Disambiguation: when more than one relation matches `matcher.source` /
   * `matcher.target`, supply `matcher.matchKind` (e.g. `'calls'`) and/or
   * `matcher.matchTitle` to select exactly one.  Throws when zero relations
   * match or when more than one still matches after disambiguation.
   *
   * Patch semantics:
   *  - `label`, `description`, `technology`: REPLACE. Null removes all authored assignments.
   *  - `tags`: REPLACE.  Empty array clears all existing tags.
   *  - `links`: REPLACE.  Empty array clears all existing links.
   *  - `metadata`: MERGE with `null`-deletion (same as `updateElement`).
   *  - `style`: MERGE per-field; absent fields are preserved.
   *
   * Multi-file behaviour: every loaded document is scanned and every match
   * across files is collected.  Throws on cross-file ambiguity.
   *
   * `extend a -> b { ... }` blocks that apply to the relationship (see
   * {@link RelationshipInfo.extendedBy}) take part as for
   * {@link updateElement}: `tags`, `links` and `metadata` act on the
   * effective values — new values go into the relationship, and the patched
   * tags, links and metadata keys are removed from every such block in every
   * loaded file (a block that ends up empty stays).  A block is identified
   * by the relationship's title, so a `label` that changes the title is
   * written into every such block too; otherwise they would stop applying.
   *
   * A block also applies to every other relationship with the same source,
   * target, kind, title and direction.  When such a block would change, the
   * update is rejected before anything changes: it would change the other
   * relationship as well.
   *
   * The defaults of the relationship's kind (see
   * {@link RelationshipInfo.fromSpecification}) are never edited: `tags: T`
   * reads as the kind tags then `T`; `links: []` brings back the kind links;
   * an empty `label` reads as the kind title; a `description` or
   * `technology` written as `''` reads as `''`.
   * A `label` that changes the identity is likewise rejected when the
   * relationship's blocks would then also apply to another relationship with
   * the new identity, or when blocks of the new identity contribute tags,
   * links or metadata (they would start applying to this relationship).
   *
   * A `label`, `tags`, `links` or `metadata` update is rejected — before
   * anything is changed — while any loaded file has syntax errors (as
   * reported by {@link validate}).  A faulty link is rejected before anything
   * changes, with an `InvalidWriteError` on `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string).  The operation is atomic in memory: when
   * any step fails, every file is restored and the error is rethrown.
   *
   * The relationship is the one `selector` addresses (see
   * {@link selectRelationship}): no match is an `InvalidWriteError` on
   * `source` (on `position` when a position is given); more than one is a
   * {@link RelationshipAmbiguityError} on `source` listing every candidate
   * with its 1-based position, which selects it when passed back.
   *
   * @param selector - Source/target plus optional matchKind, matchTitle, matchBidirectional and position
   * @param patch    - Update payload (at least one field must be specified)
   * @returns The files that changed.
   */
  updateRelationship(selector: RelationshipSelector, patch: UpdateRelationshipPatch): UpdateRelationshipResult {
    if (patch.identity !== undefined) checkRelationshipIdentity(patch.identity, checkLogicalRelationshipEndpoint);
    if (patch.navigateTo !== undefined && patch.navigateTo !== null &&
        (typeof patch.navigateTo !== 'string' || this.viewResolver().uniqueViewDeclaration(patch.navigateTo, 'any')?.type !== 'dynamic')) {
      throw new InvalidWriteError('navigateTo', 'expected the ID of one uniquely declared dynamic view');
    }
    checkMetadata(patch.metadata, true);
    checkTags(patch.tags, this.workspace);
    checkLinks(patch.links);
    checkDeclarationStylePatch(patch.style, 'relationship', this.workspace);
    const { file: filename, relation } = this.selectRelationship(selector);
    this.requireEditable(filename, selector.position === undefined ? 'source' : 'position');
    if (patch.identity !== undefined) return this.updateLogicalRelationshipIdentity(filename, relation, patch, patch.identity);
    const doc = this.document(filename);
    const relationEdits = selectedRelationshipPatchEdits(doc, relation.node, patch);
    const label = patch.label === null && !hasAuthoredRelationshipTitle(relation.node) ? undefined : patch.label;

    const clearing = {
      tags: patch.tags !== undefined,
      links: patch.links !== undefined,
      metadataKeys: patch.metadata ? Object.keys(patch.metadata) : [],
    };
    const crossFile =
      clearing.tags || clearing.links || clearing.metadataKeys.length > 0 || label !== undefined;
    const unsetTitle = label === null;
    const verify: VerifyProjectEdit[] = [];
    const relationship = unsetTitle ? this.requireRelationshipSite(filename, relation.node, 'label') : undefined;
    if (relationship) verify.push(this.verifyUnchangedRelationshipMembership(relationship));
    const name = `'${relation.sourceFqn} -> ${relation.targetFqn}'`;
    if (label !== undefined) {
      this.rejectFieldWhileSyntaxErrors('label', `relationship ${name}`, 'the extension attachment cannot be determined');
    } else if (crossFile) this.rejectWhileSyntaxErrors(`the label, tags, links or metadata of relationship ${name}`);

    const editsByFile = new Map<string, TextEdit[]>();
    addEditGroup(editsByFile, filename, relationEdits);

    // A relationship with an unresolved endpoint is not in LikeC4's model:
    // no `extend` block applies to it.
    if (crossFile && relation.resolved) {
      const identity = relationIdentity(relation);
      const oldKey = relationFingerprint(this.workspace.effectiveIdentity(identity));
      const after = label === undefined ? this.workspace.effectiveIdentity(identity)
        : this.editedRelationshipIdentity(filename, doc, relation, relationEdits);
      const newKey = relationFingerprint(after);
      const retarget = newKey !== oldKey;
      let sources: readonly { file?: string; node: ExtendRelationNode }[] = this.workspace.extendRelationBlocks(identity);
      if (unsetTitle) {
        const proof = this.authoredRelationshipIndex().extensions(filename, relation.node as object);
        if (!proof.complete) throw new InvalidWriteError('label', 'the physical extension set cannot be established', proof.related);
        sources = proof.members.map(({ file, node }) => ({ file, node: node as ExtendRelationNode }));
      }
      let literal: string | undefined;
      if (retarget && sources.length > 0) {
        if (!unsetTitle || after.title !== '') {
          const title = extensionTitleLiteral(after.title);
          if (relationFingerprint({ ...after, title: title.decoded }) !== newKey) {
            throw new InvalidWriteError('label', 'the ordinary extension title would change the attachment');
          }
          literal = title.literal;
        }
      }
      const changed: RelatedConstruct[] = [];
      for (const { file, node } of sources) {
        if (file === undefined) throw new Error(`Internal error: extend block of ${name} has no file name`);
        const blockEdits = clearExtendContributionsEdits(this.document(file), node, clearing);
        if (literal !== undefined) blockEdits.push(buildExtendRelationTitleEdit(node, literal));
        else if (unsetTitle && retarget) blockEdits.push(...removeExtendRelationTitle(node, this.document(file).fullText));
        if (relationship && retarget) {
          this.requireEditable(file, 'label');
          verify.push(this.verifyRelationshipExtension(file, [relationship], this.requireRelationshipSite(file, node, 'label'), 'label', false));
        }
        if (blockEdits.length === 0) continue;
        changed.push({ ...this.position(file, node.$cstNode?.offset ?? 0), construct: 'extend-block' });
        addEditGroup(editsByFile, file, blockEdits);
      }
      const filesOf = (locations: RelatedConstruct[]) => [...new Set(locations.map(({ file }) => file))].join(', ');
      if (changed.length > 0 && (!unsetTitle || !retarget)) {
        const others = this.relationshipsAtIdentity(oldKey, relation.node);
        if (others.length > 0) {
          const detail = `Cannot update relationship ${name}: its extend blocks (${filesOf(changed)}) would change, ` +
            `and each also applies to ${others.length} other relationship(s) with the same source, target, kind, title and direction`;
          if (retarget) throw new InvalidWriteError('label', detail, [...changed, ...others]);
          throw new Error(detail);
        }
      }
      if (retarget && !unsetTitle) {
        const others = this.relationshipsAtIdentity(newKey, relation.node);
        if (changed.length > 0 && others.length > 0) {
          throw new InvalidWriteError('label',
            `Cannot update relationship ${name}: its extend blocks (${filesOf(changed)}) would take the new title ` +
            `and also apply to ${others.length} other relationship(s) with the same source, target, kind, title and direction`,
            [...changed, ...others]);
        }
        const destinations: RelatedConstruct[] = this.workspace.extendRelationBlockList()
          .filter(({ key, block }) => key === newKey && hasContributions(readContribution(block.node.body)))
          .map(({ block }) => ({ ...this.position(block.file ?? '', block.node.$cstNode?.offset ?? 0), construct: 'extend-block' }));
        if (destinations.length > 0) {
          throw new InvalidWriteError('label', `Cannot update relationship ${name}: extend blocks (${filesOf(destinations)}) ` +
            `of the new title would apply to it and change its tags, links or metadata`, destinations);
        }
      }
    }

    const verification: VerifyProjectEdit | undefined = verify.length === 0 ? undefined :
      (...args) => verify.forEach(check => check(...args));
    const apply = () => this.applyEditGroups(editsByFile, label === undefined ? 'source' : 'label',
      undefined, undefined, undefined, undefined, verification);
    return { changedFiles: label === undefined ? apply() : refusedOn('label', apply) };
  }

  private updateLogicalRelationshipIdentity(
    file: string, relation: ResolvedRelation, patch: UpdateRelationshipPatch, identity: RelationshipIdentityPatch,
  ): UpdateRelationshipResult {
    const field = 'identity';
    const doc = this.document(file);
    const node = relation.node as RelationAstNode;
    const index = this.authoredRelationshipIndex();
    const site = this.requireRelationshipSite(file, node, field);
    const old = index.relationshipAt(site);
    if (!old) throw new InvalidWriteError(field, 'cannot locate the authored relationship');

    const resolver = new DocumentReferenceResolver(doc.ast, this.workspace);
    const endpoint = (role: 'source' | 'target') => {
      const input = identity[role];
      const previous = logicalEndpointDeclaration(this.workspace, old[role]);
      const resolution = input === undefined ? undefined : resolver.resolveInputInModel(input, old.node);
      const binding = resolution && logicalEndpointDeclaration(this.workspace, resolver.resolveInModelBinding(resolution.spelling, old.node));
      const intended = input === undefined ? previous : binding;
      if (!intended) throw new InvalidWriteError(`identity.${role}`, 'cannot establish the endpoint in the original scope');
      const changed = !previous || previous.fqn !== intended.fqn || !sameReferenceLocation(previous.location, intended.location, location => location);
      return { ...intended, spelling: changed ? resolution?.spelling : undefined, changed };
    };
    const source = endpoint('source');
    const target = endpoint('target');
    if (isSameHierarchy(source.fqn, target.fqn)) throw new InvalidWriteError('identity.target', 'the completed endpoints must be distinct and unrelated by containment');
    const connector = patchedRelationshipConnector(node, identity, this.workspace);
    const relationEdits = [
      ...relationshipHeaderEdits(node, { source: source.spelling, target: target.spelling, connector: connector.connector },
        edit => withReferenceComments(doc.fullText, edit), field),
      ...selectedRelationshipPatchEdits(doc, node, patch),
    ];
    if (relationEdits.length === 0) return { changedFiles: [] };

    const proof = index.extensions(file, old.node);
    if (!proof.complete) throw new InvalidWriteError(field, 'cannot establish the original authored extension membership', proof.related);
    const staged = refusedOn(field, () => this.parseEdited(file, applyEdits(doc.fullText, withLineEnding(relationEdits, lineEndingOf(doc.fullText)))));
    const documents = new Map(this.documents).set(file, staged);
    const workspace = new WorkspaceIndex([...documents].map(([file, parsed]) => ({ file, ast: parsed.ast })), undefined, this.workspace.fileKey);
    this.buildProjectIndexes(documents, workspace);
    const edited = this.logicalRelationshipCounterpart(file, site, index, this.authoredRelationshipIndex(workspace, documents));
    const finalIdentity = workspace.effectiveIdentity(relationIdentity({ sourceFqn: source.fqn, targetFqn: target.fqn, node: edited.node }));
    const rewrite = source.changed || target.changed || relationFingerprint(finalIdentity) !==
      relationFingerprint(this.workspace.effectiveIdentity(relationIdentity(relation)));

    const groups = new Map([[file, relationEdits]]);
    const verifies: VerifyProjectEdit[] = [this.verifyUnchangedRelationshipMembership(site, field)];
    for (const block of proof.members) {
      const { file: extensionFile } = block;
      const extension = block.node as ExtendRelationNode;
      const extensionDoc = this.document(extensionFile);
      const bodyEdits = clearExtendContributionsEdits(extensionDoc, extension, {
        tags: patch.tags !== undefined, links: patch.links !== undefined, metadataKeys: Object.keys(patch.metadata ?? {}),
      });
      if (rewrite) {
        bodyEdits.push(...this.logicalExtensionHeaderEdits(block, extensionDoc, finalIdentity, source, target));
        const extensionSite = this.requireRelationshipSite(extensionFile, extension, field);
        verifies.push(bodyEdits.length === 0
          ? this.verifyRetainedRelationshipExtension(extensionSite, field)
          : this.verifyRelationshipExtension(extensionFile, [site], extensionSite, field, false));
      } else if (bodyEdits.length > 0) {
        const receivers = index.recipients(extensionFile, extension);
        if (!receivers.complete || receivers.members.length !== 1) throw new InvalidWriteError(field,
          'cannot change an extension shared by several relationships', receivers.complete ? receivers.members.map(authoredRelationshipLocation) : receivers.related);
      }
      if (bodyEdits.length > 0) addEditGroup(groups, extensionFile, bodyEdits);
    }

    const verify: VerifyProjectEdit = (project, current, prospective, before, after, carry) => {
      let editedCarry = carry;
      if (current.has(file)) {
        const previousIndex = this.authoredRelationshipIndex(before, current);
        const nextIndex = this.authoredRelationshipIndex(after, prospective);
        const previous = previousIndex.relationshipAt(site);
        const member = this.logicalRelationshipCounterpart(file, site, previousIndex, nextIndex);
        for (const [role, intended] of [['source', source], ['target', target]] as const) {
          const requested = intended.changed ? intended : logicalEndpointDeclaration(before, previous?.[role]);
          const actual = logicalEndpointDeclaration(after, member[role]);
          if (!requested || requested.fqn !== actual?.fqn || !sameReferenceLocation(requested.location, actual?.location, carry)) {
            throw new InvalidWriteError(`identity.${role}`, `the staged endpoint does not bind to the intended declaration in project '${project}'`);
          }
        }
        const newSite = this.requireRelationshipSite(file, member.node, field);
        editedCarry = original => sameReferenceLocation(original, site, location => location) ? newSite : carry(original);
      }
      for (const check of verifies) check(project, current, prospective, before, after, editedCarry);
    };
    return { changedFiles: refusedOn(field, () => this.applyEditGroups(groups, field, undefined, undefined, undefined, undefined, verify)) };
  }

  private logicalRelationshipCounterpart(
    file: string, site: ReferenceLocation, before: AuthoredRelationshipIndex, after: AuthoredRelationshipIndex,
  ): AuthoredRelationshipMember {
    const old = before.relationshipsInFile(file);
    const next = after.relationshipsInFile(file);
    const index = old.findIndex(member => member.node.$cstNode?.offset === site.range.offset);
    if (index === -1 || next.length !== old.length || !next[index]) {
      throw new InvalidWriteError('identity', 'cannot locate the staged relationship in its original container');
    }
    return next[index];
  }

  private logicalExtensionHeaderEdits(
    block: AuthoredRelationshipMember, doc: ParsedDocument, identity: RelationIdentity,
    requestedSource: LogicalEndpointDeclaration, requestedTarget: LogicalEndpointDeclaration,
  ): TextEdit[] {
    const field = 'identity';
    const node = block.node as ExtendRelationNode;
    const resolver = new DocumentReferenceResolver(doc.ast, this.workspace);
    const matches = (binding: AuthoredRelationshipMember['source'], desired: LogicalEndpointDeclaration) => {
      const declared = logicalEndpointDeclaration(this.workspace, binding);
      return declared?.fqn === desired.fqn && sameReferenceLocation(desired.location, declared.location, location => location);
    };
    const matchingRoles = (source: LogicalEndpointDeclaration, target: LogicalEndpointDeclaration): number =>
      Number(matches(block.source, source)) + Number(matches(block.target, target));
    const forward = matchingRoles(requestedSource, requestedTarget);
    const reverse = node.isBidirectional && identity.isBidirectional ? matchingRoles(requestedTarget, requestedSource) : 0;
    const [source, target] = reverse > forward ? [requestedTarget, requestedSource] : [requestedSource, requestedTarget];
    if (Math.max(forward, reverse) === 2) {
      const current = this.workspace.resolvedKindIdentity(relationIdentity({ sourceFqn: source.fqn, targetFqn: target.fqn, node }));
      if (relationFingerprint(current) === relationFingerprint(identity)) return [];
    }
    const spelling = (role: 'source' | 'target', desired: LogicalEndpointDeclaration) => {
      if (matches(block[role], desired)) return undefined;
      const segments = desired.fqn.split('.');
      const candidates = splitImportedFqn(desired.fqn)
        ? [resolver.resolveInputInModel(desired.fqn, node)?.spelling]
        : segments.map((_, i) => segments.slice(i).join('.'));
      const candidate = candidates.find(text => text !== undefined && matches(resolver.resolveInModelBinding(text, node), desired));
      if (!candidate) throw new InvalidWriteError(`identity.${role}`, `cannot establish the endpoint in extension '${block.file}'`);
      return candidate;
    };
    const connector = relationshipConnector(identity.kind, node.dotKind && !identity.isBidirectional ? 'dot' : 'bracket', identity.isBidirectional);
    const edits = relationshipHeaderEdits(node as unknown as RelationAstNode, { source: spelling('source', source), target: spelling('target', target), connector },
      edit => withReferenceComments(doc.fullText, edit), field);
    if (removeIndent(node.title ?? '') !== identity.title) {
      if (identity.title === '') edits.push(...removeExtendRelationTitle(node, doc.fullText));
      else edits.push(buildExtendRelationTitleEdit(node, extensionTitleLiteral(identity.title).literal));
    }
    return edits;
  }

  private verifyRetainedRelationshipExtension(site: ReferenceLocation, field: string): VerifyProjectEdit {
    return (project, current, prospective, before, after, carry) => {
      if (!current.has(site.file)) return;
      const originalIndex = this.authoredRelationshipIndex(before, current);
      const stagedIndex = this.authoredRelationshipIndex(after, prospective);
      const memberSite = (member: AuthoredRelationshipMember) => relationshipSite(member.file, member.node);
      const original = originalIndex.extensionsInFile(site.file).find(member => sameReferenceLocation(site, memberSite(member), location => location));
      const staged = stagedIndex.extensionsInFile(site.file).find(member => sameReferenceLocation(site, memberSite(member), carry));
      const fail = () => new InvalidWriteError(field, `cannot preserve the relationship extension in '${site.file}' in project '${project}'`);
      if (!original || !staged) throw fail();

      for (const role of ['source', 'target'] as const) {
        const previous = logicalEndpointDeclaration(before, original[role]);
        const linked = logicalEndpointDeclaration(after, staged[role]);
        if (!previous || linked?.fqn !== previous.fqn || !sameReferenceLocation(previous.location, linked.location, carry)) throw fail();
      }
      const sameReceivers = (prior: readonly AuthoredRelationshipMember[], next: readonly AuthoredRelationshipMember[]) =>
        prior.length === next.length && prior.every(member =>
          next.filter(candidate => sameReferenceLocation(memberSite(member), memberSite(candidate), carry)).length === 1);
      const previous = originalIndex.recipients(site.file, original.node);
      const written = stagedIndex.recipients(site.file, staged.node);
      if (!previous.complete || !written.complete || !sameReceivers(previous.members, written.members)) throw fail();
      const nativeBefore = originalIndex.nativeApplicability(original);
      const nativeAfter = stagedIndex.nativeApplicability(staged);
      if ((!nativeBefore.warning && nativeAfter.warning) || nativeBefore.contributes !== nativeAfter.contributes ||
          !sameReceivers(nativeBefore.receivers, nativeAfter.receivers)) throw fail();
    };
  }

  private verifyUnchangedRelationshipMembership(site: ReferenceLocation, field = 'label'): VerifyProjectEdit {
    return (project, current, prospective, before, after, carry) => {
      if (!current.has(site.file)) return;
      const old = this.authoredRelationshipIndex(before, current);
      const next = this.authoredRelationshipIndex(after, prospective);
      const carried = carry(site);
      const original = old.relationshipAt(site);
      const edited = carried && next.relationshipAt(carried);
      const previous = original && old.extensions(site.file, original.node);
      const staged = edited && next.extensions(site.file, edited.node);
      const matches = previous?.complete && staged?.complete && previous.members.length === staged.members.length &&
        previous.members.every(member => {
          const address = this.requireRelationshipSite(member.file, member.node, field);
          return staged.members.filter(block => sameReferenceLocation(address, relationshipSite(block.file, block.node), carry)).length === 1;
        });
      if (!matches) throw new InvalidWriteError(field,
        `cannot preserve the physical relationship extension membership in project '${project}'`);
    };
  }

  /**
   * Remove the relationship `selector` addresses (see
   * {@link selectRelationship}); `removeRelationship(source, target)` is the
   * selector with endpoints only.
   *
   * Endpoints are compared as absolute FQNs (`app.api` matches `api` written
   * inside `app { ... }`), a bidirectional relationship in either order; when
   * no relationship matches by FQN, the reference text as written is compared
   * instead.  Every loaded file is searched.  No match is an
   * `InvalidWriteError` on `source` (on `position` when a position is
   * given); more than one is a {@link RelationshipAmbiguityError} on `source`
   * listing every candidate with its 1-based position, which selects it when
   * passed back (D70, D81, D87).  Both leave every file unchanged.
   *
   * `extend a -> b { ... }` blocks that applied to the removed relationship
   * and apply to no remaining one are removed too, in every loaded file: they
   * only decorated it (LikeC4 would warn that they match no relation).
   * Blocks that matched nothing before are left alone.  The operation is
   * atomic: when any step fails, no file is changed.
   *
   * @returns The files that changed, in load order.
   */
  removeRelationship(selector: RelationshipSelector): RemoveRelationshipResult;
  /**
   * @param source - Source FQN (or reference text as written)
   * @param target - Target FQN (or reference text as written)
   */
  removeRelationship(source: string, target: string): RemoveRelationshipResult;
  removeRelationship(selectorOrSource: RelationshipSelector | string, target?: string): RemoveRelationshipResult {
    const selector: RelationshipSelector =
      typeof selectorOrSource === 'string' ? { source: selectorOrSource, target: target ?? '' } : selectorOrSource;
    const { file: filename, relation } = this.selectRelationship(selector);
    const edit = removeRelationNodeEdit(this.document(filename).fullText, relation.node);
    const keys = this.relationKeys((rel) => rel.node === relation.node);

    const snapshot = this.snapshot();
    try {
      this.applyEdit(filename, edit);
      this.removeOrphanedExtendRelations(keys, () => false);
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
    return { changedFiles: [...this.sources].filter(([file, text]) => snapshot.sources.get(file) !== text).map(([file]) => file) };
  }

  /**
   * Add a new view.
   *
   * **Placement (D27, D41).**  With `opts.file` (a loaded file) the view is
   * appended to that file's first `views` block, or to a new `views` block at
   * its end.  Without it: the first `views` block of the first file, in
   * LikeC4's document order, that has one; else a new block at the end of
   * the first file with a `model` block; else of the first file.  With
   * `opts.folder` the view goes, in the file so chosen, into the first
   * `views` block whose folder is `folder` as LikeC4 reads both (`null`,
   * `''` or a blank folder: a block without folder), else into a new block
   * with that folder at the end of the file (D180).
   *
   * **Header.**  An element view is `view <id> of <target>`, `view <id>
   * extends <parent>` or `view <id>`; the body holds the title, description,
   * one `include` rule per `includes` item
   * (`include *` for an element view without items) and the `autoLayout`
   * directive (`TopBottom` unless `autoLayout` is `''` or `null`).
   *
   * **Unnamed view (lc4m-59 US-2).**  `id: null` with `type: 'element'`
   * writes an unnamed element view — the header without the id (`view of
   * <target>`, `view extends <parent>`, `view`) — with the same placement
   * and checks as a named one, and returns its address `{ file, occurrence }`
   * in the numbering of the file after the write; a named creation returns
   * nothing.  The address is not stable: a later write that adds, removes or
   * moves an unnamed element view of the file renumbers it.
   *
   * **Text.** Title and description accept ordinary text and Markdown.
   * String inputs use Markdown for multiline text and ordinary text for
   * a single line. Use `{ md }` or `{ txt }` to select a form explicitly.
   *
   * The write is rejected, with no file changed, when:
   *  - `id` is omitted (an unnamed view is requested by `null`), is `null`
   *    for a dynamic or deployment view (their grammar requires a name), is
   *    not one identifier, is reserved, or is already declared in a
   *    loaded file, would change what an existing reference links to, or
   *    is named as a bare view reference in text the parser could not
   *    recover (FR-004, D107) — field `id`;
   *  - `target` is not an element reference, or does not resolve in the
   *    chosen file — `target`;
   *  - `extends` is given together with `target`, on a dynamic or deployment
   *    view, or names no declared element view with a body, or the parent's
   *    `extends` chain leads back to `id` (LikeC4 drops such views) —
   *    `extends`;
   *  - `file` is not a loaded file — `file`;
   *  - an `includes` item is not one include rule LikeC4 applies in the new
   *    view, as {@link LikeC4Mutator.addViewRule} checks rules (references
   *    resolved in the chosen file with the `of` element's, or the
   *    `extends` parent's, scope; declared kinds, tags and colors; no
   *    construct LikeC4 drops) — `includes[i]`;
   *  - `autoLayout` is not a layout directive — `autoLayout`;
   *  - a tag is not declared — `tags[i]`; a link is faulty —
   *    `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string); `variant` is given for a view that is not dynamic,
   *    or is not `'diagram'` or `'sequence'` — `variant` (the checks of
   *    {@link LikeC4Mutator.updateView});
   *  - `folder` is not a string or null, or has a line break — `folder`.
   *
   * **Creation fields (lc4m-59 US-3).**  `tags`, `links` and a dynamic
   * view's `variant` are written where `updateView` places them: the tags
   * open the body, the links and the variant follow the title and
   * description, before the rules.  Every field is checked before anything
   * is written.
   *
   * A named dynamic view accepts `steps`, an array of steps, chains and
   * flows. The result equals creating the view and appending each statement
   * in order, before a trailing `autoLayout`. Each statement is checked in
   * the new view's scope, so `navigateTo` can name the new view. A non-array
   * or steps on another view type is rejected on `steps`. A statement
   * error names `steps[i]` and its nested field, and rolls back the whole
   * creation. An empty array has the same effect as omitting it.
   *
   * A view reference that did not resolve before (a `navigateTo` or
   * `extends` naming `id`) resolving afterwards is not a change.
   *
   * @param opts - Options for the new view
   * @returns Nothing for a named view; `{ address }` for an unnamed one
   */
  addView(opts: AddViewOpts): void;
  addView(opts: AddUnnamedViewOpts): AddUnnamedViewResult;
  addView(opts: AddViewOpts | AddUnnamedViewOpts): AddUnnamedViewResult | void {
    const id: string | null = opts.id;
    checkNewViewId(id, opts.type);
    if (id !== null) {
      if (this.viewIds().has(id)) {
        // LikeC4 reports `Duplicate view` for two views of one id in the
        // project, whatever their types (`viewChecks`).
        throw new InvalidWriteError('id', `a view '${id}' is already declared (in a loaded file)`);
      }
      this.rejectCapturedName(id, 'view', 'id', `a view '${id}'`);
    }
    const target = opts.type === 'element' && opts.target !== undefined && opts.target !== '' ? opts.target : undefined;
    if (target !== undefined) checkReferenceInput(target, 'target');
    const parentId = opts.extends !== undefined && opts.extends !== '' ? opts.extends : undefined;
    if (parentId !== undefined) {
      if (opts.type !== 'element') {
        throw new InvalidWriteError('extends', `a ${opts.type} view cannot extend another view; only element views extend element views`);
      }
      if (target !== undefined) {
        throw new InvalidWriteError('extends', `a view cannot have both 'of' (target '${target}') and 'extends': LikeC4's grammar allows one of them`);
      }
      checkViewId(parentId, 'extends');
    }
    // The creation fields, with the checks of `updateView` (US-3), before anything is written.
    if (opts.tags !== undefined) {
      if (!Array.isArray(opts.tags)) throw new InvalidWriteError('tags', `expected an array of tags, got ${JSON.stringify(opts.tags)}`);
      checkTags(opts.tags, this.workspace);
    }
    checkLinks(opts.links);
    checkNewViewVariant(opts.variant, opts.type);
    checkAutoLayout(opts.autoLayout);
    checkViewsFolder(opts.folder);
    const addressed = opts.block === undefined ? undefined : checkPlacementAddress<ViewsBlockNode>(
      'views', opts.block, { file: opts.file, folder: opts.folder }, this.documents, this.editableScope(),
    );
    const chosen = addressed ? addressedPlacement('views', addressed) : chooseBlockPlacement<ViewsBlockNode>('views', this.editableDocuments(), opts.file);
    const filename = chosen.file;
    const doc = this.document(filename);
    let placement: BlockPlacement<ViewsBlockNode> = chosen;
    let header: { folder?: string } | undefined;
    if (!addressed && opts.folder !== undefined) {
      const block = viewsBlockByFolder<ViewsBlockNode>(doc, opts.folder);
      placement = block ? { file: filename, block } : { file: filename };
      if (!block && viewsFolder(opts.folder) !== undefined) header = { folder: opts.folder as string };
    }
    const targetRef = target !== undefined ? this.resolveWritten(doc, filename, target, 'target', 'views') : undefined;
    const parent = parentId !== undefined ? extendsParent(this.views, id ?? undefined, parentId) : undefined;

    const document = this.views.documents.findIndex((d) => d.file === filename);
    const resolver = this.viewResolver();
    const place = { type: opts.type, document, frame: targetRef?.fqn ?? (parent ? resolver.frame(parent) : undefined) };
    opts.includes?.forEach((item, i) => {
      const field = `includes[${i}]`;
      const expression = typeof item === 'string' ? viewIncludeExpression(item) : undefined;
      if (expression === undefined) {
        throw new InvalidWriteError(
          field,
          `${JSON.stringify(item)} is not exactly one include rule of a ${opts.type} view: expected its predicates, such as '*' or 'app.api, app.db'`,
        );
      }
      checkViewRule({ kind: 'include', expression }, place, resolver, this.workspace, { kind: field, expression: field });
    });

    const steps = 'steps' in opts ? opts.steps : undefined;
    checkInitialViewSteps(steps, opts.type);
    if (addressed) this.checkDestinationSyntax(filename, opts.file !== undefined);
    const { file: _file, block: _block, folder: _folder, steps: _steps, ...view } = opts as
      AddViewOpts | (AddUnnamedViewOpts & { steps?: never });
    const edit = addViewEdit(
      doc,
      placement,
      {
        ...view,
        id: id ?? undefined,
        target: targetRef?.spelling,
        ...(parentId === undefined && { extends: undefined }),
      },
      header,
    );
    const inserted = insertedRanges(doc.fullText, [edit]);
    const before = this.referenceSnapshot();
    const snapshot = this.snapshot();
    try {
      refusedOn(destinationField(!!addressed, opts.file !== undefined, 'file'), () => this.applyEdit(filename, edit, 'id'));
      // Read back from the rebuilt index: the new view's position among the
      // unnamed element views of the file after the write (INV-1).
      const address = id === null ? this.insertedViewAddress(filename, inserted) : undefined;
      this.rejectChangedReferences(
        before,
        new Map([[filename, inserted]]),
        id ?? `${address!.file} #${address!.occurrence}`,
        { field: 'id', action: 'adding the view' },
      );
      if (address) return { address };
      if (id !== null && steps) {
        for (const [index, statement] of steps.entries()) {
          const dynamic = this.selectDynamicView(id);
          const field = `steps[${index}]`;
          if ('keyword' in statement) this.writeAuthoredStatement(dynamic, { kind: 'flow', statement }, undefined, field);
          else if ('segments' in statement) this.writeAuthoredStatement(dynamic, { kind: 'chain', statement }, undefined, field);
          else this.writeAuthoredStatement(dynamic, { kind: 'step', statement }, undefined, field);
        }
      }
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
  }

  /**
   * Update the own properties of the view the selector `id` names — a view
   * id, or an unnamed view's address `{ file, occurrence }` (US-6, D33,
   * lc4m-59 P6):
   *  - `title`, `description`: REPLACE; `null` removes the property, `''` is
   *    written as an empty string;
   *  - `tags`, `links`: REPLACE the whole list (`[]` removes them);
   *  - `autoLayout`: replaces the last `autoLayout` rule in place (the one
   *    LikeC4 uses), or is appended as the last rule; `null` removes every
   *    `autoLayout` rule;
   *  - `order`, `routing`, `variant`: REPLACE (D181); `null` removes them;
   *  - `block` selects an existing block of this file, even when its folder
   *    equals the current one. The current block leaves other edits in force.
   *  - Without `block`, `folder` (D180): the declaration — its text as written, with the
   *    comments directly above it — moves into the first `views` block of
   *    its file whose folder is `folder` as LikeC4 reads both (`null`, `''`
   *    or a blank folder: a block without folder), or into a new block with
   *    that folder at the end of the file, re-indented; the block it leaves
   *    stays.  Nothing moves when its own block has that folder.  The move
   *    is checked like other view writes: a reference that would link to
   *    something else rejects it (INV-8).  The view then gets the shared
   *    styles of its new block.
   *
   * Properties are written where the grammar puts them — tags open the body,
   * the other properties follow the tags and precede the first rule or step
   * — and a declaration without a body gets one.  Text and comments outside
   * the replaced values are kept.  Unlike element writes, the update is
   * allowed while other loaded files have syntax errors (D42); an edit that
   * would leave the view's own file unparsable is refused.
   *
   * @returns `{ changedFiles }`: the view's file, or none when nothing changed
   * @throws {InvalidWriteError} on `id` (the view selector `id` is malformed — not a string or an
   *   object, an object with other keys than `file` and `occurrence` — names
   *   no view, names a view declared more than once, or the view's file is
   *   not editable), `id.file` (not a string, or an address whose file is
   *   not loaded), `id.occurrence` (not a whole number from 1, or past the
   *   unnamed views of the file),
   *   `title` / `description` (invalid text form), `tags` / `tags[i]`
   *   (not an array, an undeclared tag), `links` / `links[i].url` /
   *   `links[i].label` (not an array; no link object, a missing or invalid
   *   URL; a label that is not a string), `autoLayout` (not a layout directive),
   *   `order`, `routing`, `variant` (not a value of the property),
   *   `folder` (not a string or null, a line break, or a move that would
   *   change what a reference links to)
   */
  updateView(id: ViewSelector, patch: UpdateViewPatch): ViewWriteResult {
    const view = this.selectWrittenView(id);
    const file = this.viewFile(view);
    this.requireEditable(file, 'id');
    if (typeof patch !== 'object' || patch === null) {
      throw new InvalidWriteError('patch', `expected an object of view properties, got ${JSON.stringify(patch)}`);
    }
    if (patch.tags !== undefined) {
      if (!Array.isArray(patch.tags)) throw new InvalidWriteError('tags', `expected an array of tags, got ${JSON.stringify(patch.tags)}`);
      checkTags(patch.tags, this.workspace);
    }
    checkLinks(patch.links);
    if (patch.order !== undefined && patch.order !== null && !(Number.isSafeInteger(patch.order) && patch.order >= 0)) {
      throw new InvalidWriteError('order', `${JSON.stringify(patch.order)} is not a non-negative safe integer (null removes the property)`);
    }
    if (patch.routing !== undefined && patch.routing !== null && patch.routing !== 'spline' && patch.routing !== 'ortho') {
      throw new InvalidWriteError('routing', `${JSON.stringify(patch.routing)} is not a routing: expected 'spline' or 'ortho' (null removes the property)`);
    }
    // lc4m-59 US-4, US-5: the patch is evaluated as the final declaration before any edit.
    const finalType = this.finalViewType(patch.type, view);
    const clauses = evaluateViewClauses(view, patch, finalType);
    if (clauses.variant.kind === 'set') checkViewVariant(patch.variant, true);
    if (patch.autoLayout !== undefined && patch.autoLayout !== null) {
      if (patch.autoLayout === '') {
        throw new InvalidWriteError('autoLayout', "'' is not a layout directive; null removes every autoLayout rule");
      }
      checkAutoLayout(patch.autoLayout);
    }
    checkViewsFolder(patch.folder);
    const addressed = patch.block === undefined ? undefined : checkPlacementAddress<ViewsBlockNode>(
      'views', patch.block, { file, folder: patch.folder }, this.documents, this.editableScope(),
    );
    const doc = this.document(file);
    const before = doc.fullText;
    if (addressed) this.checkDestinationSyntax(file, false);
    const edits = updateViewEdits(doc, view, addressed ? { ...patch, folder: addressed.node.folder ?? null } : patch);
    const header = clauses.headerChanges || finalType !== view.type ? this.viewHeaderChange(view, file, clauses, finalType, patch) : undefined;
    const snapshot = this.snapshot();
    try {
      if (header) header.apply(edits);
      else if (edits.length > 0) refusedOn(addressed ? 'block' : 'id', () => this.applyEditsToFile(file, edits));
      if (addressed || patch.folder !== undefined) this.moveViewToFolder(reselection(view), file, patch);
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
    return { changedFiles: this.sources.get(file) === before ? [] : [file] };
  }

  /** The type a view update leaves `view` with: `type` when given (lc4m-59 US-4), else its own. */
  private finalViewType(type: unknown, view: ViewDeclaration): ViewType {
    if (type === undefined) return view.type;
    if (typeof type !== 'string' || !VIEW_TYPES.includes(type as ViewType)) {
      throw new InvalidWriteError('type', `${JSON.stringify(type)} is not a view type: expected ${VIEW_TYPES.map((t) => `'${t}'`).join(', ')}`);
    }
    return type as ViewType;
  }

  /**
   * The header change of a view update, checked before any edit: the type
   * keyword of a conversion (lc4m-59 US-4) and the `of` / `extends` clause
   * (US-5).  A new `target` must resolve to an element, a new `extends`
   * must name an element view declared once with a body and must not close
   * an `extends` cycle in any interpretation that reads the view's file
   * (P5).  Its `apply` writes the header edits with the patch's other edits
   * in one write, under the Binding rule: every reference of the
   * interpretations that read the file keeps what it links to, those whose
   * scope changes — in the bodies of the view and of every view that
   * extends it — included, and the new clause links to the declaration this
   * update selected in each of them.  A conversion instead lists what
   * breaks as {@link ViewIdentityError} `incompatible-conversion` (see
   * {@link conversionInventory}).
   */
  private viewHeaderChange(
    view: ViewDeclaration, file: string, clauses: ViewClausePlan, finalType: ViewType, patch: UpdateViewPatch,
  ): { apply(edits: TextEdit[]): void } {
    const converting = finalType !== view.type;
    const field = converting ? 'type' : clauses.field!;
    const doc = this.document(file);
    const location = viewDeclarationLocation(view);
    if (!location) throw new Error(`Internal error: ${viewName(view)} in '${file}' has no key token`);
    const key: ReferenceLocation = { file, range: { offset: location.range.offset, end: location.range.end } };
    const check = this.viewBindingCheck();
    let clause = clauses.finalClause;
    let parentKey: ReferenceLocation | undefined;
    let extendsParent: string | undefined;
    if (clauses.target.kind === 'set') {
      clause = { keyword: 'of', text: this.resolveWritten(doc, file, clauses.target.value, 'target', 'views').spelling };
    } else if (clauses.extends.kind === 'set') {
      const parentId = clauses.extends.value;
      extendsParent = parentId;
      checkViewId(parentId, 'extends');
      const parent = extendsParentDeclaration(this.views, parentId, 'extends');
      const parentLocation = viewDeclarationLocation(parent);
      parentKey = parentLocation && { file: parentLocation.file, range: { offset: parentLocation.range.offset, end: parentLocation.range.end } };
      check.rejectExtendsCycle(key, parentId, [file], 'extends');
    }
    const headerEdits = [
      ...viewTypeKeywordEdits(doc.fullText, view, finalType),
      ...(clauses.headerChanges ? viewClauseEdits(doc.fullText, view, clause) : []),
    ];
    const conversion = converting ? this.conversionInventory(view, file, finalType, clauses, patch, check, key) : undefined;
    const rescoped = conversion ? conversion.rescoped : check.rescopedBodies(key, [file]);
    const added = clauses.target.kind === 'set' || clauses.extends.kind === 'set' ? clause : undefined;
    const header = (view.node.$cstNode as unknown as { range: { start: { line: number; character: number } } }).range.start;
    return {
      apply: (edits) => {
        // A trial write leaves out what the target grammar lacks — and names an unnamed source, which the
        // target type declares only with a name — so that the references of the rest are judged under the
        // target type; with any item it is refused, so it is never published.
        const trial = conversion?.trial ?? [];
        const verification = this.viewBindingVerification(check, field, [file], (carry) => {
          const after = carry(key);
          const expected = parentKey && carry(parentKey);
          return {
            rewritten: { rescoped },
            edited: conversion ? { before: key, ...(after && { after }) } : {},
            ...(added && after && {
              newClause: {
                view: after,
                keyword: added.keyword,
                item: { file, line: header.line + 1, column: header.character + 1, text: `${added.keyword} ${added.text}` },
                ...(expected && { expected }),
                selected: this.boundProject?.id ?? FLAT_INTERPRETATION,
              },
            }),
          };
        }, conversion && (() => {
          if (clauses.field) check.rejectNewClause(clauses.field);
          conversion.refuse(check.recordedViolations());
        }), extendsParent === undefined ? undefined : (now, carry) => {
          // P5 on the final declaration: a conversion makes edges to and from the view live or dead.
          const after = carry(key);
          return after && check.finalExtendsCycle(now, after, extendsParent, 'extends');
        });
        refusedOn(patch.block ? 'block' : field, () => this.applyEditGroups(
          new Map([[file, [...headerEdits, ...edits, ...trial]]]), field, undefined, undefined, undefined, undefined, verification,
        ));
      },
    };
  }

  /** A view name no loaded source spells anywhere: the name of an unnamed source in a conversion's trial write. */
  private unusedViewName(): string {
    for (let i = 1; ; i++) {
      const name = `unnamedView${i}`;
      if (![...this.sources.values()].some((text) => text.includes(name))) return name;
    }
  }

  /**
   * What a conversion of `view` to `finalType` (lc4m-59 US-4) must check,
   * collected before the write at the positions before it: the items the
   * final declaration shows by itself ({@link staticConversionItems}, each
   * written predicate item re-checked under the target type with
   * {@link checkViewRule}, references left to the Binding rule), the
   * incoming references that require the current type, and — through
   * `refuse`, given what the Binding rule recorded on the write — every
   * reference that breaks the rule under the target type.  `refuse` throws
   * {@link ViewIdentityError} `incompatible-conversion` with all of them
   * when there is any, on the field of the contract's Machine reasons row.
   */
  private conversionInventory(
    view: ViewDeclaration, file: string, finalType: ViewType, clauses: ViewClausePlan, patch: UpdateViewPatch,
    check: ViewBindingCheck, key: ReferenceLocation,
  ): {
    trial: readonly TextEdit[];
    rescoped: (entry: CatalogueEntry) => boolean;
    refuse(references: readonly CatalogueEntry[]): void;
  } {
    const text = this.document(file).fullText;
    const resolver = this.viewResolver();
    // The body read as the target type's: a deployment view's references resolve in deployment scopes.
    const place: ViewDeclaration = {
      ...view,
      type: finalType,
      ...(finalType === 'deployment' && { body: { $type: 'DeploymentViewBody', $container: view.node, $cstNode: view.body?.$cstNode } }),
    };
    const fits: PredicateItemCheck = (kind, expression) => {
      try {
        checkViewRule({ kind, expression }, place, resolver, this.workspace, { kind: 'type', expression: 'type' }, { unresolved: 'binding' });
        return true;
      } catch (error) {
        if (error instanceof InvalidWriteError) return false;
        throw error;
      }
    };
    const statics = staticConversionItems(view, text, finalType, clauses, finalViewsBlock(view, this.views.blocks(), patch), fits);
    const incoming = check.incomingRequiringType(key, view.type, finalType, [file]);
    const incomingKeys = new Set(incoming.map((entry) => referenceLocationKey({ file: entry.file, range: entry.range })));
    const at = (entry: CatalogueEntry, kind: IncompatibleItem['kind'], written: string): IncompatibleItem =>
      ({ file: entry.file, line: entry.range.line + 1, column: entry.range.column + 1, kind, text: written });
    const inside = (entry: CatalogueEntry, ranges: readonly TextRange[]): boolean =>
      entry.file === file && ranges.some((range) => entry.range.offset >= range.offset && entry.range.offset < range.end);
    const body = view.body?.$cstNode;
    const trial: TextEdit[] = statics.removals.map(({ offset, end }): TextEdit => ({ offset, end, newText: '' }));
    const keyword = statics.items.some((item) => item.kind === 'unnamed') ? viewDeclarationLocation(view) : undefined;
    if (keyword) trial.push({ offset: keyword.range.end, end: keyword.range.end, newText: ` ${this.unusedViewName()}` });
    return {
      trial,
      // The whole body is read under the target type's scopes.
      rescoped: (entry) => body !== undefined && inside(entry, [body]),
      refuse: (references) => {
        const items = [
          ...statics.items,
          ...incoming
            .filter((entry) => !inside(entry, statics.ranges))
            .map((entry) => at(entry, 'incoming-reference', `${entry.node.$type === 'ElementViewRef' ? 'extends' : 'navigateTo'} ${entry.text}`)),
          ...references
            .filter((entry) => !incomingKeys.has(referenceLocationKey({ file: entry.file, range: entry.range })) && !inside(entry, statics.ranges))
            .map((entry) => at(entry, 'reference', entry.text)),
        ].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
        if (items.length === 0) return;
        throw new ViewIdentityError(
          conversionField(items), 'incompatible-conversion',
          `${viewName(view)} cannot be converted from ${article(view.type)} view to ${article(finalType)} view: ` +
            `${items.length === 1 ? 'one item is' : `${items.length} items are`} incompatible, and nothing is removed implicitly`,
          { incompatible: items },
        );
      },
    };
  }

  /**
   * Rename the view declared once as `id` to `newId` (lc4m-59 US-1): the
   * declaration's name and every view reference that links to that
   * physical declaration — `navigateTo` in predicate `with` bodies,
   * relation predicates, dynamic steps, model and deployment relationship
   * bodies and global predicates, and `extends` of element views — are
   * rewritten in one write, in every loaded interpretation that reads an
   * edited file.  A physical reference is rewritten when one interpretation
   * that reads it proves a link to the renamed declaration and every other
   * proves a link to it or to nothing (P1, P2); any other reference with
   * the same text — one that links to another view, or to nothing in every
   * interpretation, an element named like the view, a title, a comment —
   * stays as written.  Every other reference of those interpretations
   * follows the Binding rule (INV-3).  Renaming to the current id changes
   * nothing.  Manual layout snapshots are not touched: a snapshot keyed by
   * the old id no longer applies.  Only a named view is renamed.
   *
   * The rename is refused, with no file changed:
   *  - on `id`: no authored view `id`, an id declared more than once, an
   *    unnamed view's address, or a view declared in a file the mutator
   *    cannot edit;
   *  - on `newId`: not one identifier; declared by an authored view (with
   *    or without a body) in an interpretation that reads an edited file; a
   *    reference that must be rewritten lies in a read-only source; text
   *    the parser could not recover, or a view reference with several
   *    candidates, in a checked interpretation names `id` or `newId` (the
   *    released "cannot be proved" form); a reference that links to the
   *    renamed view in one interpretation and to another declaration (or to
   *    another after the new text) in another — a {@link ViewIdentityError}
   *    `interpretation-conflict` with each project's binding; or a
   *    reference that would lose its binding or become ambiguous.
   *
   * @returns `{ changedFiles }`, in load order
   */
  renameView(id: string, newId: string): ViewWriteResult {
    const view = this.selectWrittenView(id);
    if (view.id === undefined) {
      throw new InvalidWriteError('id', 'an unnamed view has no id to rename; renameView renames a named view');
    }
    const file = this.viewFile(view);
    this.requireEditable(file, 'id');
    checkViewId(newId, 'newId');
    if (newId === view.id) return { changedFiles: [] };
    const location = viewDeclarationLocation(view);
    if (!location) throw new Error(`Internal error: the view '${view.id}' in '${file}' has no name token`);
    const editedKey: ReferenceLocation = { file, range: { offset: location.range.offset, end: location.range.end } };

    const check = this.viewBindingCheck();
    const references = check.referencesToRename(view.id, editedKey, [file]);
    const edits = new Map<string, TextEdit[]>();
    const rewrite = (at: string, offset: number, end: number): void => {
      edits.set(at, [...(edits.get(at) ?? []), { offset, end, newText: newId }]);
    };
    rewrite(file, editedKey.range.offset, editedKey.range.end);
    for (const entry of references) rewrite(entry.file, entry.range.offset, entry.range.end);
    const files = [...edits.keys()];
    check.rejectDeclaredViewId(newId, files, 'newId');
    for (const entry of references) {
      if (this.editableFiles && !this.editableFiles.has(entry.file)) {
        check.rejectReadOnlyRename(entry, editedKey, 'newId', `links to '${view.id}' but lies in a read-only source, which the rename would need to rewrite`, this.boundProject!.id);
      }
    }
    for (const project of check.checkedInterpretations(files)) {
      check.rejectUnprovable(this.interpretationBefore(project), new Set([view.id, newId]), 'newId');
    }

    // P2: where each rewritten token starts after the write, keyed by its location before it.
    const after = new Map<string, ReferenceLocation>();
    for (const [at, fileEdits] of edits) {
      let shift = 0;
      for (const { offset, end } of [...fileEdits].sort((a, b) => a.offset - b.offset)) {
        after.set(referenceLocationKey({ file: at, range: { offset, end } }), { file: at, range: { offset: offset + shift, end: offset + shift + newId.length } });
        shift += newId.length - (end - offset);
      }
    }
    const sites = new Map(references.map((entry) => {
      const key = referenceLocationKey({ file: entry.file, range: entry.range });
      return [key, after.get(key)!] as const;
    }));
    const edited = { before: editedKey, after: after.get(referenceLocationKey(editedKey))! };
    const verification = this.viewBindingVerification(check, 'newId', files, () => ({ rewritten: { sites }, edited }));
    const changedFiles = refusedOn('newId', () =>
      this.applyEditGroups(edits, 'newId', undefined, undefined, undefined, undefined, verification));
    return { changedFiles };
  }

  /**
   * Move the declaration of the view `selector` names — a view id, or an
   * unnamed view's address — into another loaded editable file of the same
   * project (lc4m-59 US-6).  The move carries the text of the released
   * folder move: on lines of its own, the declaration with its directly
   * attached leading comments and the trailing comment of its last line;
   * sharing a line with other code, the declaration alone.  It goes to the
   * end of the addressed block, taking its folder. Without an address it
   * goes to the end of the destination's first `views` block with the requested
   * `folder` (an omitted folder keeps the effective folder of its current
   * block; `null`, `''` or a blank folder mean a block without folder), or
   * into a new block at the end of the file; the source block stays, even
   * when empty.  Type, id, header and body are kept, re-indented.  Shared
   * styles of the destination block apply to element and dynamic views.
   *
   * Every reference in the files the move edits keeps what it links to,
   * per interpretation that reads them (Binding rule): those in the moved
   * text included, through the move's carry (P2); a reference that linked to
   * nothing may start linking to the moved view only.  LikeC4 picks the
   * automatic drill-down of an element node among the element views of that
   * element in the parsed model's order, so a move may change which view it
   * picks; written `navigateTo` keeps its target.  Imports and manual
   * layout snapshots are not touched.
   *
   * The move is refused, with no file changed:
   *  - on `id` (the selector): as {@link updateView} selects; the source is
   *    read-only, or holds text the parser could not recover;
   *  - on `folder`: a folder with a line break;
   *  - on `block` for a selector conflict, and on `block` or its fields
   *    for an invalid address. With only a block, destination failures
   *    (same file, relative values, project or import visibility, syntax) use `block`.
   *    Duplicate ids and changed bindings still use `file`.
   *  - on `file`: the destination is not loaded, read-only or the current
   *    file; the moved text holds an `icon` or `link` value starting with
   *    `./` or `../`; an interpretation that reads the source does not read
   *    the destination; the view's id is declared by another authored view
   *    in an interpretation that reads the destination; a reference would
   *    lose its binding, link to another declaration or become ambiguous
   *    or cannot be proved; or
   *    a reference needs different outcomes in different interpretations
   *    (`interpretation-conflict`).
   *
   * @returns `{ changedFiles }` (both files, in load order) and, for an
   *   unnamed view, its new `address`
   */
  moveView(selector: ViewSelector, options: MoveViewOptions): MoveViewResult {
    const view = this.selectWrittenView(selector);
    const from = this.viewFile(view);
    this.requireEditable(from, 'id');
    const cst = view.node.$cstNode;
    const source = this.document(from);
    if (!cst || source.errors.some(({ offset, length }) => offset < cst.end && offset + Math.max(1, length) > cst.offset)) {
      throw new InvalidWriteError('id', `${viewName(view)} holds text the parser could not recover and cannot be moved`);
    }
    if (typeof options !== 'object' || options === null) {
      throw new InvalidWriteError('file', `expected the options { file, folder? }, got ${JSON.stringify(options)}`);
    }
    if (options.block !== undefined) checkViewsFolder(options.folder);
    const addressed = options.block === undefined ? undefined : checkPlacementAddress<ViewsBlockNode>(
      'views', options.block, { file: options.file, folder: options.folder }, this.documents, this.editableScope(),
    );
    const field = destinationField(!!addressed, options.file !== undefined, 'file');
    const file = addressed?.file ?? options.file!;
    checkFile(file, this.documents.keys());
    this.requireEditable(file, 'file');
    if (file === from) {
      throw new InvalidWriteError(field, `'${file}' is the file ${viewName(view)} is declared in; updateView({ folder }) moves it to another block of its file`);
    }
    if (!addressed) checkViewsFolder(options.folder);
    const folder = options.folder === undefined ? viewsFolder(view.block.folder) : options.folder;
    const [relative] = relativeValues(view.node);
    if (relative) {
      throw new InvalidWriteError(field, `moving ${viewName(view)} would change its relative ${relative.kind} '${relative.value}', which LikeC4 resolves from the declaring file`);
    }
    const location = viewDeclarationLocation(view);
    if (!location) throw new Error(`Internal error: ${viewName(view)} in '${from}' has no key token`);
    const key: ReferenceLocation = { file: from, range: { offset: location.range.offset, end: location.range.end } };
    const check = this.viewBindingCheck();
    check.requireVisibleIn(from, file, field);
    if (view.id !== undefined) check.rejectDeclaredViewId(view.id, [file], 'file', key);

    const destination = this.document(file);
    if (addressed) this.checkDestinationSyntax(file, options.file !== undefined);
    const eol = lineEndingOf(destination.fullText);
    const carried = declarationText(source.fullText, cst.offset, cst.end);
    const cut = buildRemovalEdit(source.fullText, carried.offset, carried.end);
    const block = addressed?.node ?? viewsBlockByFolder<ViewsBlockNode>(destination, folder);
    const blockCst = block?.$cstNode as CstNodeLike | undefined;
    let moved: ReturnType<typeof renderMovedDeclaration>;
    let insertion: TextEdit[];
    // How the insertion ends after the moved text: an existing block's closing line keeps its
    // indentation (or nothing, where the block's lines are left as they are); a new block closes with `}`.
    let endings: Array<{ text: string; tail: string }>;
    if (block && blockCst) {
      const blockIndent = getNodeIndent(block, destination.fullText);
      const inserts = BodyInsertions.forBlock(blockCst, destination.fullText, blockIndent, eol);
      moved = renderMovedDeclaration(carried, inserts.innerIndent, eol, source.fullText);
      inserts.append(moved.text + eol);
      insertion = inserts.apply([]);
      endings = [{ text: moved.text + eol, tail: blockIndent }, { text: moved.text + eol, tail: '' }];
    } else {
      moved = renderMovedDeclaration(carried, '  ', eol, source.fullText);
      const header = viewsFolder(folder) === undefined ? {} : { folder: folder as string };
      insertion = [blockInsertEdit('views', destination, {}, () => moved.text, { ...header, preserveSnippetLineEndings: true })];
      endings = [{ text: moved.text, tail: `${eol}}${eol}` }];
    }
    // P2: where the moved text starts in the destination after the write, from how the insertion is
    // built — its last lines, followed only by the tail — never by searching the inserted text.
    let base: number | undefined;
    let shift = 0;
    for (const edit of withLineEnding(insertion, eol).sort((a, b) => a.offset - b.offset)) {
      const ending = endings.find(({ text, tail }) => edit.newText.endsWith(text + tail));
      if (ending) base = edit.offset + shift + edit.newText.length - ending.tail.length - ending.text.length;
      shift += edit.newText.length - (edit.end - edit.offset);
    }
    if (base === undefined) throw new Error(`Internal error: the moved text of ${viewName(view)} does not end its insertion`);
    const start = base;
    const movedCarry: CarryReferenceLocation = (old) => {
      if (old.file !== from) return undefined;
      const range = moved.carry(old.range);
      return range && { file, range: { offset: start + range.offset, end: start + range.end } };
    };
    const after = movedCarry(key);
    if (!after) throw new Error(`Internal error: the key token of ${viewName(view)} is not carried by the move`);

    const edits = new Map<string, TextEdit[]>([[from, [{ offset: cut.offset, end: cut.end, newText: cut.newText }]], [file, insertion]]);
    const verification = this.viewBindingVerification(check, 'file', [from, file], () => ({
      rewritten: { movedCarry }, edited: { before: key, after },
    }), () => check.rejectDivergentBindings('file', field));
    // An unnamed view's address after the move, known before the write: one past the unnamed element
    // views of the destination before the end of the block it joins (every one, for a new block at the end).
    const bound = blockCst ? blockCst.end : Infinity;
    const occurrence = view.id !== undefined ? undefined : 1 + this.views.declarations().filter((declaration) =>
      declaration.file === file && declaration.occurrence !== undefined && (declaration.node.$cstNode?.offset ?? Infinity) < bound).length;
    const snapshot = this.snapshot();
    const changedFiles = refusedOn(field, () => this.applyEditGroups(edits, 'file', undefined, undefined, undefined, undefined, verification));
    if (occurrence === undefined) return { changedFiles };
    const placed = this.views.declarations().find((declaration) =>
      declaration.file === file && declaration.occurrence !== undefined && viewDeclarationLocation(declaration)?.range.offset === after.range.offset);
    if (placed?.occurrence !== occurrence) {
      this.restore(snapshot);
      throw new Error(`Internal error: the moved unnamed view is not at ${file} #${occurrence} after the write; nothing was written`);
    }
    return { changedFiles, address: { file, occurrence } };
  }

  /** How view selectors are resolved in this mutator (P6). */
  private viewSelection(): ViewSelectionContext {
    return { fileKey: this.workspace.fileKey, generatedView: (id) => this.generatedViewProjection().classify(id) };
  }

  /**
   * P3 over the current state (lc4m-59): the views LikeC4 generates for the
   * selected project — the flat one, without implicit views, or the bound
   * one with its `implicitViews` setting — built once per rebuild of the
   * indices, so a batch step sees the results of the earlier steps.
   */
  private generatedViewProjection(): GeneratedViewProjection {
    if (this.generatedViews?.views === this.views) return this.generatedViews.projection;
    const documents = this.boundProject
      ? this.boundProject.files.map((file) => this.document(file))
      : flatDocumentOrder(this.documents).map(([, document]) => document);
    this.unmodelled ??= unmodelledInventory([...this.documents].map(([file, parsed]) => ({ file, parsed })), this.views, this.boundProject !== undefined);
    const resolver = this.viewResolver();
    const projection = new GeneratedViewProjection({
      documents: documents.map((document) => document.ast),
      workspace: this.workspace,
      views: this.views,
      viewOf: (view) => resolver.linkedViewOf(view),
      implicitViews: this.boundProject?.config.implicitViews === true,
      inventory: this.unmodelled,
    }, this.generatedViewProviders());
    this.generatedViews = { views: this.views, projection };
    return projection;
  }

  /** The provider projects the selected project imports from, with the FQNs its imports request (the join of P3). */
  private generatedViewProviders(): GeneratedViewsProvider[] {
    if (!this.boundProject || !this.projectInventory || !this.projectIndexes) return [];
    const requested = new Map<string, string[]>();
    for (const declaration of this.listImports()) {
      for (const { target } of declaration.items) {
        if (!target) continue;
        const roots = requested.get(target.project);
        if (roots) roots.push(target.localFqn);
        else requested.set(target.project, [target.localFqn]);
      }
    }
    return [...requested].map(([project, roots]) => {
      const { files } = this.projectInventory!.find(({ id }) => id === project)!;
      const documents = files.map((file) => ({ file, parsed: this.documents.get(file) ?? this.providerDocuments.get(file)! }));
      return {
        documents: documents.map(({ parsed }) => parsed.ast),
        workspace: this.projectIndexes!.get(project)!,
        project,
        requested: roots,
        unrecovered: unmodelledInventory(documents, undefined, true).some((name) => name.place === 'unrecovered'),
      };
    });
  }

  /** The one authored view `selector` names, in write mode (P6); refusals on `id`. */
  private selectWrittenView(selector: ViewSelector): ViewDeclaration {
    return selectView(this.views, selector, this.viewSelection(), 'write');
  }

  /** The one authored view `selector` names, which must be a dynamic view (D52); refusals on `id`. */
  private selectDynamicView(selector: ViewSelector): ViewDeclaration {
    return requireDynamicView(this.selectWrittenView(selector));
  }

  /**
   * Resolve the addressed block again after header and property edits reparse
   * the file. Without an address, move into the first `views` block
   * of `file` whose folder is `folder` as LikeC4 reads both, or into a new
   * block with that folder at the end of the file (D180, P12); nothing when
   * its own block has that folder.  The references the declaration carries
   * are paired under their new frames — the destination block's ordinal,
   * the view's ordinal in it (P20) — and keep their targets (INV-8); a new
   * block goes after every other, so no other frame changes.
   */
  private moveViewToFolder(selector: ViewSelector, file: string, { folder, block }: UpdateViewPatch): void {
    const view = this.selectWrittenView(selector);
    const wanted = viewsFolder(folder);
    const doc = this.document(file);
    const blocks = topLevelBlocks<ViewsBlockNode>(doc, 'views');
    const destination = block
      ? blockAt<ViewsBlockNode>('views', block, this.documents, this.editableScope()).node
      : viewsBlockByFolder<ViewsBlockNode>(doc, folder);
    if (block ? destination === view.block : viewsFolder(view.block.folder) === wanted) return;
    const ordinal = destination ? blocks.indexOf(destination) : blocks.length;
    const sameName = destination ? (destination.views ?? []).filter((other) => other['name'] === view.id).length : 0;
    const { edits, moved } = moveViewToBlockEdits(doc, view, destination, wanted === undefined ? undefined : (folder as string));
    const relocated = (frames: readonly string[]): string[] => [
      `views#${ordinal}`,
      ...(frames.length > 1 ? [`view:${view.id ?? ''}#${sameName}`, ...frames.slice(2)] : []),
    ];
    const carried = (record: ReferenceRecord): boolean =>
      record.file === file && record.offset !== undefined && record.offset >= moved.offset && record.offset < moved.end;
    // The views after it in its own block with the same descriptor (`view:` for unnamed views) move up one ordinal.
    const sourceBlock = `views#${blocks.indexOf(view.block)}`;
    const descriptor = `view:${view.id ?? ''}`;
    const position = (view.block.views ?? []).filter((other) => other['name'] === view.id).indexOf(view.node);
    const shifted = (frames: readonly string[]): readonly string[] | undefined => {
      const [block, frame] = frames;
      if (block !== sourceBlock || frame === undefined || !frame.startsWith(`${descriptor}#`)) return undefined;
      const ordinal = Number(frame.slice(descriptor.length + 1));
      return ordinal > position ? [block, `${descriptor}#${ordinal - 1}`, ...frames.slice(2)] : undefined;
    };
    this.writeViewEdits(file, edits, new Set(), folder === undefined ? 'block' : 'folder', {
      expectedPrefix: (record) => {
        if (carried(record)) return referencePrefix(record.file, relocated(record.frames), record.role, record.text);
        const frames = record.file === file ? shifted(record.frames) : undefined;
        return frames ? referencePrefix(record.file, frames, record.role, record.text) : record.key.slice(0, record.key.lastIndexOf('#'));
      },
    }, undefined, block ? 'block' : 'folder');
  }

  /**
   * Remove the declaration of the view the selector names — a view id, or
   * an unnamed view's address `{ file, occurrence }` (US-8, lc4m-59 P6) —
   * and, by the
   * reference policy of FR-001 (lc4m-15.30 US-2), reject or cascade the
   * references to it from outside the declaration.  A manual layout
   * snapshot of the view, if one exists, is not touched.
   *
   * References inside the declaration itself — a view navigating to itself
   * — are removed with it and do not block (D43).  Outside it:
   *  - `extends` of an element view rejects the removal in both modes (D56),
   *    naming every view of the `extends` chain;
   *  - a `navigateTo` in an element predicate's `with` (any view, or a
   *    global predicate group, D184), or in a relation predicate's `with`, a
   *    dynamic step, a relationship or deployment relationship body (a
   *    dynamic view) rejects the removal by
   *    default; with `cascade: true` the `navigateTo` property is removed,
   *    and a predicate's `with { … }` it empties goes with it;
   *  - the view id in text the parser could not recover rejects the
   *    removal in both modes (D61, D92).
   * Rejections are a {@link ReferencedRemovalError} on `id` listing every
   * reference.  The operation is atomic.
   *
   * @param id      - Id of the view
   * @param options - `cascade`: remove the referring `navigateTo` properties
   * @returns `{ changedFiles }` — the view's file and the files the cascade
   *   edited, in load order — and, with `cascade`, the references the
   *   cascade removed
   * @throws {ReferencedRemovalError} on `id` for a removal the references
   *   reject
   * @throws {InvalidWriteError} on `id` (the view selector `id` is malformed — not a string or an
   *   object, an object with other keys than `file` and `occurrence` — names
   *   no view, names a view declared more than once, or the view's file is
   *   not editable), `id.file` (not a string, or an address whose file is
   *   not loaded), `id.occurrence` (not a whole number from 1, or past the
   *   unnamed views of the file), or when
   *   an edit would leave a file that does not parse
   */
  removeView(selector: ViewSelector, options: RemoveOptions = {}): ViewWriteResult & { cascaded?: CascadedReference[] } {
    const view = this.selectWrittenView(selector);
    const cascade = options.cascade === true;
    const catalogue = this.referenceCatalogue();
    const own = new Set<object>([view.node]);
    const listed = new Map<CatalogueEntry, boolean>();
    // An unnamed view has no id: nothing can reference it.
    const id = view.id;
    for (const entry of id === undefined ? [] : catalogue.toView(id)) {
      if (isInsideAny(entry.node, own)) continue; // removed with the view (D43)
      if (entry.role === 'view-extends') {
        listed.set(entry, false);
        if (entry.view?.id !== undefined) {
          for (const extension of extendsChain(catalogue, entry.view.id)) if (!listed.has(extension)) listed.set(extension, false);
        }
        continue;
      }
      listed.set(entry, entry.role === 'navigate-to' && !entry.unmodelled);
    }
    const { plan, cascaded } = this.settleRemoval(listed, new Set(id === undefined ? [] : [id]), {
      field: 'id',
      subject: viewName(view),
      cascade,
      instanceIds: new Map(),
      nameClass: 'view',
      plan: (entries) => planNavigateToCascade(entries),
      owned: (file, offset, end) => file === view.file && within(view.node.$cstNode, offset, end),
    });

    const file = view.file;
    if (file === undefined) throw new Error(`Internal error: ${viewName(view)} has no file`);
    const before = this.referenceSnapshot(new Set([view.node, ...(plan?.removed ?? [])]));
    const snapshot = this.snapshot();
    try {
      refusedOn('id', () => this.applyRemovalGroups([{ file, node: view.node }], plan, 'id'));
      this.rejectChangedReferences(before, new Map(), id ?? selectorText(reselection(view)), { field: 'id', action: 'removing the view' });
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
    const changedFiles = [...this.sources.keys()].filter((name) => this.sources.get(name) !== snapshot.sources.get(name));
    return cascade ? { changedFiles, cascaded } : { changedFiles };
  }

  /**
   * Add a rule of any kind but `autoLayout` (written with
   * {@link updateView}) to the view the selector `id` names, as
   * {@link updateView} selects it (US-6, D177): an `include` /
   * `exclude` by the expression written after the keyword; a `style` by its
   * targets text, style fields and notation; a `group` by its title, props
   * and nested rules; a `rank` by its value and targets text; an
   * `includeAncestors` by its value; a `global predicate` / `global style`
   * by the definition's name (see {@link ViewRuleSpec}).
   *
   * Placed before the rule at `opts.before` (an address at any depth, see
   * {@link ViewRuleAddress}: the rule joins that rule's container), at the
   * end of the group at `opts.into` (after its props), or by default at the
   * view's top level after the last item of the body — before it when that
   * item is an `autoLayout` rule; in a dynamic view after the last step.  A
   * declaration without a body gets one.  The rule is written one construct
   * per line, nested rules one level deeper, with the file's line ending.
   * A `group` title with a line break is written as one literal with exactly
   * the given content (lc4m-64 US-6): its `\n` / `\r\n` and tabs as given,
   * continuation lines not re-indented; a title without one is written as
   * one line, a tab as a space.
   *
   * The rule must be one LikeC4 applies at that place, as
   * `checkRuleSpec` checks it (FR-002): a kind the container holds (no
   * `group` or `rank` outside element views, no `includeAncestors` outside
   * deployment views, no global reference in deployment views, no `exclude`
   * in dynamic views, only predicates, global predicates and groups inside a
   * group); predicates as before (references in the view's scope, declared
   * kinds and tags, nothing LikeC4 drops); targets that are exactly one list
   * of element expressions resolving in the view (nodes and instances in a
   * deployment view, where `element.kind` / `element.tag` are rejected);
   * valid style values; `rank same` targets with one written parent; global
   * references to a definition of the right type; single-line notation; a
   * `group` title that is a string (line breaks allowed).
   *
   * @returns `{ changedFiles }`: the view's file
   * @throws {InvalidWriteError} on `id`, `before.*`, `into.*` or `rule.*`
   *   (the rule's field, `rule.rules[i].*` for a group's rules)
   */
  addViewRule(id: ViewSelector, rule: ViewRuleSpec, opts: { before?: ViewRuleAddress; into?: ViewRuleAddress } = {}): ViewWriteResult {
    const view = this.selectWrittenView(id);
    const at = ruleInsertion(view, opts);
    this.checkRule(view, rule, at.group !== undefined);
    const file = this.viewFile(view);
    const doc = this.document(file);
    const lines = (indent: string): string => generateRule(indent, rule, '  ', lineEndingOf(doc.fullText));
    const anchor = at.before?.node.$cstNode?.offset;
    const edits = at.group ? addGroupRuleEdits(doc, at.group, lines, anchor) : addViewRuleEdits(doc, view, lines, anchor);
    this.writeViewEdits(file, edits, new Set(), ruleField(rule));
    return { changedFiles: [file] };
  }

  /**
   * Replace the rule at `address` of the view the selector `id` names (as
   * {@link updateView} selects it) — of any kind,
   * `autoLayout` included, at any depth — with a rule of any kind
   * {@link addViewRule} takes, checked as it checks it for the container of
   * the replaced rule, and written as it writes it (a `group` title with a
   * line break as one literal with exactly the given content, lc4m-64
   * US-6).  A group goes with its nested rules.
   *
   * @returns `{ changedFiles }`: the view's file
   * @throws {InvalidWriteError} on `id`, `address.*` or `rule.*`
   */
  replaceViewRule(id: ViewSelector, address: ViewRuleAddress, rule: ViewRuleSpec): ViewWriteResult {
    const view = this.selectWrittenView(id);
    const old = ruleAt(view, address, 'address');
    this.checkRule(view, rule, old.parent !== undefined);
    const file = this.viewFile(view);
    const doc = this.document(file);
    const edit = replaceViewRuleEdit(doc, old.node, (indent) => generateRule(indent, rule, '  ', lineEndingOf(doc.fullText)));
    this.writeViewEdits(file, [edit], new Set([old.node]), ruleField(rule));
    return { changedFiles: [file] };
  }

  /**
   * Patch the rule at `address` of the view the selector `id` names (as
   * {@link updateView} selects it), in place (D187):
   * - `style` — `targets` replaced, `style` merged per field (`null`
   *   removes the field; removing the last one leaves `{ }`), `notation`
   *   replaced (`null` removes it);
   * - `group` — `title`, `color`, `border`, `opacity` replaced (`null`
   *   removes; a new prop goes before the group's rules); a `title` with a
   *   line break is written as one literal with exactly the given content
   *   (lc4m-64 US-6), as {@link addViewRule} writes it;
   * - `rank` — `value` replaced (`null` removes it: LikeC4 then uses
   *   `same`), `targets` replaced;
   * - `includeAncestors` — `value`;
   * - `globalPredicate` / `globalStyle` — `name`;
   * - `autoLayout` — `direction`, `rankSep`, `nodeSep`, `routing` replaced;
   *   `null` removes `rankSep`, `nodeSep` or `routing` (lc4m-64 US-7).  The
   *   tokens keep the grammar's order — direction, spacings, routing — and
   *   the rule keeps its position, so the last `autoLayout` rule is still
   *   the one LikeC4 uses.  {@link updateView}`({ autoLayout })` is
   *   unchanged.
   * `patch.kind` is the kind of the rule at the address.  Every other byte
   * of the rule — comments, separators, field order, `sizing` — is kept.
   * An `include` / `exclude` rule is replaced with {@link replaceViewRule}.
   * Each patched value is checked as {@link addViewRule} checks it: targets
   * and the `rank same` parent of the patched rank, style values,
   * single-line notation, a string `title`, global names of the right type;
   * an `autoLayout` patch sets a field, takes the grammar's direction and
   * routing keywords, whole spacings from 0 to `Number.MAX_SAFE_INTEGER`,
   * no `direction: null`, and leaves no `nodeSep` without a `rankSep`.
   * For an `autoLayout` patch the forms of `id`, `address` and `patch` are
   * checked first, in that order, as the CLI and `apply` check them; then
   * the view, the rule at the address, its kind and the final rule.
   *
   * @returns `{ changedFiles }`: the view's file; none for an `autoLayout`
   *   patch or a multi-line group `title` that leaves the file's bytes as
   *   they are
   * @throws {InvalidWriteError} on `id`, `address.*`, `patch` (an
   *   `autoLayout` patch with no field) or `patch.*`
   */
  updateViewRule(id: ViewSelector, address: ViewRuleAddress, patch: ViewRuleUpdatePatch): ViewWriteResult {
    if (typeof patch === 'object' && patch !== null && (patch as { kind?: unknown }).kind === 'autoLayout') {
      // An autoLayout patch checks the forms of its inputs before any lookup, as the CLI and apply do (lc4m-64 US-7).
      checkViewSelector(id, 'id');
      ruleAddressShape(address, 'address');
      autoLayoutPatchShape(patch, 'patch');
    }
    const view = this.selectWrittenView(id);
    const rule = ruleAt(view, address, 'address');
    const targets = (rule.node.targets as { $cstNode?: { text?: string } } | undefined)?.$cstNode?.text;
    const value = typeof rule.node.value === 'string' ? rule.node.value : undefined;
    const spacing = (key: 'rankSep' | 'nodeSep') => (typeof rule.node[key] === 'number' ? { [key]: rule.node[key] as number } : {});
    checkRulePatch(
      patch,
      { kind: rule.kind, ...(targets !== undefined && { targets }), ...(value !== undefined && { value }), ...spacing('rankSep'), ...spacing('nodeSep') },
      { scope: 'view', view, group: rule.parent !== undefined },
      this.viewResolver(),
      this.workspace,
      'patch',
    );
    if (patch.kind === 'globalPredicate' && typeof patch.name === 'string') {
      this.rejectDroppingGlobalPredicates(view, { kind: 'globalPredicate', name: patch.name }, 'patch');
    }
    const file = this.viewFile(view);
    // The references a patch rewrites are replaced on purpose: the targets list, or the global reference itself.
    const removed = new Set<object>();
    if ('targets' in patch && patch.targets !== undefined && rule.node.targets) removed.add(rule.node.targets as object);
    if (patch.kind === 'globalPredicate' || patch.kind === 'globalStyle') removed.add(rule.node);
    const field = patch.kind === 'globalPredicate' || patch.kind === 'globalStyle' ? 'patch.name' : 'targets' in patch ? 'patch.targets' : 'patch';
    // The lc4m-64 inputs — an autoLayout patch, a multi-line group title — report the file only when its bytes change.
    const compared = patch.kind === 'autoLayout' || (patch.kind === 'group' && typeof patch.title === 'string' && /[\r\n]/.test(patch.title));
    const before = this.document(file).fullText;
    this.writeViewEdits(file, updateViewRuleEdits(this.document(file), rule, patch), removed, field);
    return { changedFiles: compared && this.document(file).fullText === before ? [] : [file] };
  }

  /**
   * Move the rule at `from` of the view the selector `id` names (as
   * {@link updateView} selects it) — any kind, `autoLayout`
   * included, at any depth — to the boundary `to` (D178, P19): parent path
   * plus terminal index, both in the pre-move state.  `to` is `[i]` before
   * the top-level rule `i` (`[n]` after the last one), `[i, j]` before rule
   * `j` of the group at `i` (`[i, n]` at its end), and so on at any depth.
   * Moving a rule right before or right after itself changes nothing
   * (`changedFiles: []`).  The rule's text — the range of its node,
   * comments outside it left in place — moves as written: its structural
   * lines are re-indented to the destination with the file's line ending,
   * and every multi-line literal of the rule and its nested rules (`title`,
   * `notes`, `notation`) keeps its bytes, line breaks included (lc4m-64
   * US-6).
   *
   * @returns `{ changedFiles }`
   * @throws {InvalidWriteError} on `id`, `from.*`, or `to` — not a boundary,
   *   inside the moved rule itself (a group into itself or a descendant), or
   *   in a container that does not take the rule's kind (`style` or
   *   `autoLayout` into a group)
   */
  moveViewRule(id: ViewSelector, from: ViewRuleAddress, to: number[]): ViewWriteResult {
    const view = this.selectWrittenView(id);
    const file = this.viewFile(view);
    this.requireEditable(file, 'id');
    const rule = ruleAt(view, from, 'from');
    const boundary = ruleBoundary(view, to, 'to');
    if (isOwnRuleBoundary(rule.path, to)) return { changedFiles: [] };
    if (isInsideRule(rule.path, to)) {
      throw new InvalidWriteError('to', `${JSON.stringify(to)} lies inside the moved rule at ${JSON.stringify(rule.path)}`);
    }
    const container = boundary.group ? 'group' : viewContainer(view.type);
    if (!containerAllows(container, rule.kind)) {
      throw new InvalidWriteError(
        'to',
        `${JSON.stringify(to)} is in ${boundary.group ? 'a group' : `a ${view.type} view`}, which does not take ${rule.kind === 'include' || rule.kind === 'exclude' || rule.kind === 'autoLayout' ? 'an' : 'a'} ${rule.kind} rule`,
      );
    }
    const edits = moveViewRuleEdits(this.document(file), view, rule, {
      ...(boundary.group && { group: boundary.group }),
      ...(boundary.before && { before: boundary.before }),
    });
    this.writeViewEdits(file, edits, new Set(), 'to');
    return { changedFiles: [file] };
  }

  /**
   * Remove the rule at `address` of the view the selector `id` names (as
   * {@link updateView} selects it): any kind of rule,
   * `autoLayout` included, at any depth (a group with its nested rules),
   * with the lines it fills; a trailing comma goes with it.
   *
   * @returns `{ changedFiles }`: the view's file
   * @throws {InvalidWriteError} on `id`, `address.index` / `address.path` / `address.text`
   */
  removeViewRule(id: ViewSelector, address: ViewRuleAddress): ViewWriteResult {
    const view = this.selectWrittenView(id);
    const old = ruleAt(view, address, 'address');
    const file = this.viewFile(view);
    this.writeViewEdits(file, [removeViewRuleEdit(this.document(file), old.node)], new Set([old.node]), 'address');
    return { changedFiles: [file] };
  }

  /**
   * Add one item to the `include` / `exclude` rule at `rule` (any depth) of
   * the view the selector `id` names, as {@link updateView} selects it, an
   * unnamed view included (lc4m-64 US-1).  `item` is the text of one
   * predicate item: an element or relation expression with an optional
   * `where` and an optional `with`.  It goes before the item at
   * `opts.before` (`{ index, text? }` of that rule), else after the rule's
   * last item, as one list element: a comma is written where the list needs
   * one; every other item keeps its bytes.
   *
   * The item is checked as an item of a new rule of that kind at that place
   * (US-2): references in the view's scope, declared kinds, tags and colors,
   * a typed `navigateTo`, and the place restrictions of {@link addViewRule}
   * (no `with` in an `exclude` or a deployment view, no relation predicate
   * in a dynamic view, …).
   *
   * Checked in this order: the input form; the view; the view's file is
   * editable (else `rule`); the rule address, `before` and the item.
   *
   * @returns `{ changedFiles }`: the view's file
   * @throws {InvalidWriteError} on `id`, `rule` (not editable, a rule
   *   without items), `rule.index` / `rule.path` / `rule.text`,
   *   `before` / `before.index` / `before.text`, or `item` (not exactly one
   *   item, a check of the item at its place)
   */
  addViewRuleItem(id: ViewSelector, rule: ViewRuleAddress, item: string, opts: { before?: RulePartAddress } = {}): ViewWriteResult {
    // The input form in the order of `apply`: the selector first.
    checkViewSelector(id, 'id');
    ruleAddressShape(rule, 'rule');
    itemTextShape(item);
    if (opts.before !== undefined) partAddressShape(opts.before, 'before');
    const { file, entry, place } = this.viewItemRule(id, rule, 'rule');
    return this.writeItem(file, addItemEdits(entry, item, opts.before, place));
  }

  /**
   * Patch the item at `address` — a rule address plus `item: { index,
   * text? }` — of an `include` / `exclude` rule of the view the selector
   * `id` names (lc4m-64 US-1, US-3, US-4).  `patch.expression` replaces the
   * item's expression (one element or relation expression, without `where`
   * and `with`) and keeps its `where` and `with`; `patch.where` edits the
   * condition ({@link WherePatch}); `patch.with` patches the properties
   * ({@link WithPatch}).  The parts are written as one minimal edit of the
   * item; the rest of the item and of the rule keeps its bytes.
   *
   * A `null` in `with` is resolved against the item before the write; every
   * written value is checked for the final expression.  The final item is
   * checked at its place as {@link addViewRuleItem} checks a new one, each
   * failure on the field of the part that holds it; kept parts are
   * re-checked only when the expression changes (on `patch.expression`).
   * A patch the item already reads changes nothing.
   *
   * A `where` patch, `null` included, of an item the parser recovered
   * without an operand (`->`, `* where not`; see {@link ViewPredicateItem})
   * is refused on `patch.where`, also when `expression` would complete the
   * item, unless an earlier check refuses the call.
   *
   * Checked in this order: the input form; the view; the view's file is
   * editable (else `address`); the addresses; the parts.
   *
   * @returns `{ changedFiles }`: the view's file, or none when nothing changed
   * @throws {InvalidWriteError} on `id`, `address` (not editable, a rule
   *   without items), `address.index` / `address.path` / `address.text`,
   *   `address.item` / `address.item.index` / `address.item.text`, `patch`,
   *   `patch.expression`, `patch.where`, `patch.where.<field>`,
   *   `patch.with`, `patch.with.<field>`, `patch.with.style`,
   *   `patch.with.style.<field>`
   */
  updateViewRuleItem(id: ViewSelector, address: ViewRuleItemAddress, patch: RuleItemPatch): ViewWriteResult {
    checkViewSelector(id, 'id');
    compositeAddressShape(address, 'address', 'viewRule', 'item');
    itemPatchShape(patch);
    const { file, entry, place } = this.viewItemRule(id, address, 'address');
    return this.writeItem(file, updateItemEdits(entry, address.item, 'address.item', patch, place));
  }

  /**
   * Remove the item at `address` — a rule address plus `item: { index,
   * text? }` — of an `include` / `exclude` rule of the view the selector
   * `id` names (lc4m-64 US-1), with its separator; every other item keeps
   * its bytes.  The rule's only item is not removed: remove the rule with
   * {@link removeViewRule}.
   *
   * Checked in this order: the input form; the view; the view's file is
   * editable (else `address`); the addresses.
   *
   * @returns `{ changedFiles }`: the view's file
   * @throws {InvalidWriteError} on `id`, `address` (not editable, a rule
   *   without items), `address.index` / `address.path` / `address.text`,
   *   `address.item` (the rule's only item), `address.item.index` /
   *   `address.item.text`
   */
  removeViewRuleItem(id: ViewSelector, address: ViewRuleItemAddress): ViewWriteResult {
    checkViewSelector(id, 'id');
    compositeAddressShape(address, 'address', 'viewRule', 'item');
    const { file, entry, place } = this.viewItemRule(id, address, 'address');
    return this.writeItem(file, removeItemEdits(entry, address.item, 'address.item', 'remove the rule with removeViewRule', place));
  }

  /**
   * Set or remove the folder of the `views` block at `block` (US-8, D179):
   * `{ file, index }`, the block's position among the `views` blocks of a
   * loaded file.  `patch.folder` replaces the written folder string, or is
   * written after the keyword (`views '<folder>' {`); `null`, `''` or a
   * blank folder remove it (`views {`).  Every view of the block then reads
   * that folder.  A folder equal to the block's, as LikeC4 reads both,
   * changes nothing.
   *
   * @returns `{ changedFiles }`: the block's file, or none when nothing changed
   * @throws {InvalidWriteError} on `block`, `block.file`, `block.index`,
   *   `patch` (not an object) or `folder` (not a string or null, a line break)
   */
  updateViewsBlock(block: ViewsBlockAddress, patch: { folder?: string | null }): ViewWriteResult {
    const entry = viewsBlockAt(this.views, this.editableFiles ?? this.sources.keys(), block);
    if (typeof patch !== 'object' || patch === null) {
      throw new InvalidWriteError('patch', `expected an object of views block properties, got ${JSON.stringify(patch)}`);
    }
    checkViewsFolder(patch.folder);
    if (patch.folder === undefined || viewsFolder(entry.folder) === viewsFolder(patch.folder)) return { changedFiles: [] };
    const file = entry.file!;
    const folder = viewsFolder(patch.folder) === undefined ? undefined : patch.folder!;
    this.writeViewEdits(file, [viewsBlockFolderEdit(this.document(file), entry, folder)], new Set(), 'folder');
    return { changedFiles: [file] };
  }

  /**
   * Add a shared style to the `views` block at `block` (US-8, D179): a
   * `style` or `globalStyle` rule (the `views` row of the kind table),
   * checked as {@link addViewRule} checks it, with its references resolved
   * as LikeC4 scopes a `views` block — an element, then a deployment node,
   * then an instance; a target that links to a deployment node or instance
   * is rejected, as LikeC4 drops it from the style.  LikeC4 applies the
   * shared styles before the own rules of each element and dynamic view of
   * the block, not to its deployment views.  It is written before the shared
   * style at `opts.before`, or after the block's last shared style (before
   * its first view when it has none).
   *
   * @returns `{ changedFiles }`: the block's file
   * @throws {InvalidWriteError} on `block.*`, `before.*` or `rule.*`
   */
  addViewsBlockStyle(block: ViewsBlockAddress, rule: ViewRuleSpec, opts: { before?: ViewsBlockStyleAddress } = {}): ViewWriteResult {
    const entry = viewsBlockAt(this.views, this.editableFiles ?? this.sources.keys(), block);
    checkRuleSpec(rule, { scope: 'global', container: 'viewsBlock', node: entry.node }, this.viewResolver(), this.workspace, 'rule');
    const before = opts.before !== undefined ? viewsBlockStyleAt(entry, opts.before, 'before') : undefined;
    const file = entry.file!;
    const edits = addViewsBlockStyleEdits(this.document(file), entry, (indent) => generateRule(indent, rule), before?.node.$cstNode?.offset);
    this.writeViewEdits(file, edits, new Set(), ruleField(rule));
    return { changedFiles: [file] };
  }

  /**
   * Patch the shared style at `address` of the `views` block at `block`, in
   * place, as {@link updateViewRule} patches a view rule (D187): a `style`'s
   * targets replaced, fields merged, notation replaced; a `globalStyle`'s
   * name.  Patched values are checked in the scope of the block.
   *
   * @returns `{ changedFiles }`: the block's file
   * @throws {InvalidWriteError} on `block.*`, `address.*` or `patch.*`
   */
  updateViewsBlockStyle(block: ViewsBlockAddress, address: ViewsBlockStyleAddress, patch: ViewRulePatch): ViewWriteResult {
    const entry = viewsBlockAt(this.views, this.editableFiles ?? this.sources.keys(), block);
    const rule = viewsBlockStyleAt(entry, address, 'address');
    const targets = (rule.node.targets as { $cstNode?: { text?: string } } | undefined)?.$cstNode?.text;
    checkRulePatch(
      patch,
      { kind: rule.kind, ...(targets !== undefined && { targets }) },
      { scope: 'global', container: 'viewsBlock', node: entry.node },
      this.viewResolver(),
      this.workspace,
      'patch',
    );
    const file = entry.file!;
    // The references a patch rewrites are replaced on purpose: the targets list, or the global reference itself.
    const removed = new Set<object>();
    if ('targets' in patch && patch.targets !== undefined && rule.node.targets) removed.add(rule.node.targets as object);
    if (patch.kind === 'globalStyle') removed.add(rule.node);
    const field = patch.kind === 'globalStyle' ? 'patch.name' : 'targets' in patch ? 'patch.targets' : 'patch';
    this.writeViewEdits(file, updateViewRuleEdits(this.document(file), rule, patch), removed, field);
    return { changedFiles: [file] };
  }

  /**
   * Remove the shared style at `address` of the `views` block at `block`,
   * with the lines it fills.
   *
   * @returns `{ changedFiles }`: the block's file
   * @throws {InvalidWriteError} on `block.*` or `address.*`
   */
  removeViewsBlockStyle(block: ViewsBlockAddress, address: ViewsBlockStyleAddress): ViewWriteResult {
    const entry = viewsBlockAt(this.views, this.editableFiles ?? this.sources.keys(), block);
    const rule = viewsBlockStyleAt(entry, address, 'address');
    const file = entry.file!;
    this.writeViewEdits(file, [removeViewRuleEdit(this.document(file), rule.node)], new Set([rule.node]), 'address');
    return { changedFiles: [file] };
  }

  /**
   * Add a predicate group `name` to the `global` block (US-9, D182, P10):
   * its `include` / `exclude` predicates, each checked as a rule of an
   * element view written in the global scope (references resolve as LikeC4
   * scopes `global { }`: an element, then a deployment node, then an
   * instance).  A predicate whose reference links to a deployment node, an
   * instance or an element through an instance is rejected: LikeC4 1.60.0
   * stops computing every view that uses the group (D208).  A view's `global predicate <name>` then includes what they
   * include.
   *
   * **Placement.**  The first `global` block of `opts.file`; without it,
   * of the first file in LikeC4's document order that has one; else a new
   * block at the end of the first file with a `model` block; else of the
   * first file.  A file with several `global` blocks gets the definition in
   * its first one.
   *
   * @returns `{ changedFiles }`: the file written
   * @throws {InvalidWriteError} on `name` (not one identifier, or used by a
   *   predicate group or dynamic predicate group), `predicates` (none: LikeC4
   *   drops an empty group), `predicates[i].*`, `file`
   * With `opts.block` (batch `block`, CLI `--block`), append to that existing block.
   * Invalid addresses fail on `block` or its fields. A conflicting file fails on
   * `block`. Destination syntax errors use `file` if supplied, otherwise `block`.
   */
  addGlobalPredicateGroup(name: string, predicates: ViewRuleText[], opts: { file?: string; block?: BlockAddress } = {}): GlobalWriteResult {
    return this.addGlobalDefinition({ type: 'predicateGroup', name, predicates }, opts.file, opts.block);
  }

  /**
   * Add a dynamic predicate group `name` to the `global` block, as
   * {@link addGlobalPredicateGroup} adds a predicate group: its predicates
   * are `include` rules of a dynamic view (LikeC4's grammar has no
   * `exclude` there), referenced by a dynamic view's `global predicate`.
   *
   * @throws {InvalidWriteError} on `name`, `predicates`, `predicates[i].*` (an `exclude` on `predicates[i].kind`), `file`
   * With `opts.block` (batch `block`, CLI `--block`), append to that existing block.
   * Invalid addresses fail on `block` or its fields. A conflicting file fails on
   * `block`. Destination syntax errors use `file` if supplied, otherwise `block`.
   */
  addGlobalDynamicPredicateGroup(name: string, predicates: ViewRuleText[], opts: { file?: string; block?: BlockAddress } = {}): GlobalWriteResult {
    return this.addGlobalDefinition({ type: 'dynamicPredicateGroup', name, predicates }, opts.file, opts.block);
  }

  /**
   * Add a global style `name` to the `global` block (placement as
   * {@link addGlobalPredicateGroup}): `style <name> <targets> { … }` with
   * its targets, style fields and notation, checked as a view `style` rule
   * written in the global scope.  A view's or a `views` block's
   * `global style <name>` then applies it.
   *
   * @throws {InvalidWriteError} on `name` (not one identifier, or used by a
   *   global style or style group), `targets` (none, or not one list of
   *   element expressions resolving in the global scope), `style.<field>`,
   *   `notation`, `file`
   * With `opts.block` (batch `block`, CLI `--block`), append to that existing block.
   * Invalid addresses fail on `block` or its fields. A conflicting file fails on
   * `block`. Destination syntax errors use `file` if supplied, otherwise `block`.
   */
  addGlobalStyle(name: string, style: GlobalStyleSpec, opts: { file?: string; block?: BlockAddress } = {}): GlobalWriteResult {
    if (typeof style !== 'object' || style === null) throw new InvalidWriteError('targets', `${JSON.stringify(style)} is not a global style`);
    return this.addGlobalDefinition({ type: 'style', name, targets: style.targets, ...(style.style !== undefined && { style: style.style }), ...(style.notation !== undefined && { notation: style.notation }) }, opts.file, opts.block);
  }

  /**
   * Add a style group `name` to the `global` block (placement as
   * {@link addGlobalPredicateGroup}): its `style` rules, each checked as a
   * view `style` rule written in the global scope.
   *
   * @throws {InvalidWriteError} on `name`, `styles` (none: LikeC4 drops an empty group), `styles[i].*`, `file`
   * With `opts.block` (batch `block`, CLI `--block`), append to that existing block.
   * Invalid addresses fail on `block` or its fields. A conflicting file fails on
   * `block`. Destination syntax errors use `file` if supplied, otherwise `block`.
   */
  addGlobalStyleGroup(name: string, styles: StyleRuleSpec[], opts: { file?: string; block?: BlockAddress } = {}): GlobalWriteResult {
    return this.addGlobalDefinition({ type: 'styleGroup', name, styles }, opts.file, opts.block);
  }

  /**
   * Patch the global style `name` in place (US-9), as {@link updateViewRule}
   * patches a view `style` rule (D187): `targets` REPLACE (at least one,
   * NE), `style` fields MERGE (`null` removes a field), `notation` REPLACE
   * (`null` removes it).  Every other byte is kept.  Values are checked in
   * the global scope.
   *
   * @returns `{ changedFiles }`: the definition's file
   * @throws {InvalidWriteError} on `name` (no such global style, or the name
   *   is defined more than once in its namespace), `patch` / `patch.<field>`
   */
  updateGlobalStyle(name: string, patch: GlobalStylePatch): GlobalWriteResult {
    const definition = globalDefinitionAt(this.globals, 'style', name);
    if (typeof patch !== 'object' || patch === null) throw new InvalidWriteError('patch', `${JSON.stringify(patch)} is not a global style patch`);
    for (const key of Object.keys(patch)) {
      if (!['targets', 'style', 'notation'].includes(key)) {
        throw new InvalidWriteError(`patch.${key}`, 'unknown field for a patch of a global style; expected one of targets, style, notation');
      }
    }
    const rulePatch = { kind: 'style', ...patch } as ViewRulePatch;
    const targets = (definition.node.targets as { $cstNode?: { text?: string } } | undefined)?.$cstNode?.text;
    const place = { scope: 'global', container: 'styleGroup', node: definition.block.node } as const;
    checkRulePatch(rulePatch, { kind: 'style', ...(targets !== undefined && { targets }) }, place, this.viewResolver(), this.workspace, 'patch');
    const file = definition.file!;
    const rule = { index: 0, path: [0], kind: 'style', node: definition.node, items: [], members: [] } as unknown as ViewRuleEntry;
    const removed = new Set<object>();
    if (patch.targets !== undefined && definition.node.targets) removed.add(definition.node.targets as object);
    this.writeViewEdits(file, updateViewRuleEdits(this.document(file), rule, rulePatch), removed, patch.targets !== undefined ? 'patch.targets' : 'patch');
    return { changedFiles: [file] };
  }

  /**
   * Add a rule to the group `name` of `type` — a predicate group, a dynamic
   * predicate group or a style group (US-9) — before the rule at
   * `opts.before`, else at the end of the group.  The rule is checked as a
   * rule of that group type in the global scope: `include` / `exclude` in a
   * predicate group, `include` in a dynamic one, `style` in a style group.
   *
   * @returns `{ changedFiles }`: the definition's file
   * @throws {InvalidWriteError} on `type` (not a group type), `name`,
   *   `before.*` or `rule.*`
   */
  addGlobalRule(type: GlobalType, name: string, rule: ViewRuleSpec, opts: { before?: GlobalRuleAddress } = {}): GlobalWriteResult {
    const group = globalGroup(globalDefinitionAt(this.globals, type, name));
    checkRuleSpec(rule, { scope: 'global', container: group.type, node: group.block.node }, this.viewResolver(), this.workspace, 'rule');
    const before = opts.before !== undefined ? globalRuleAt(group, opts.before, 'before') : undefined;
    const file = group.file!;
    const edits = addGlobalRuleEdits(this.document(file), group, (indent) => generateRule(indent, rule), before?.node.$cstNode?.offset);
    this.writeViewEdits(file, edits, new Set(), ruleField(rule));
    return { changedFiles: [file] };
  }

  /**
   * Update the rule at `address` of the group `name` of `type` (US-9,
   * D195).  In a predicate group or a dynamic predicate group the rule is
   * replaced whole by `rule`, a predicate `{ kind, expression }` checked as
   * {@link addGlobalRule} checks it (`include` ↔ `exclude` in a predicate
   * group; `include` only in a dynamic one) — so the group's last predicate
   * can be changed without emptying it.  In a style group `rule` is a
   * `style` patch applied as {@link updateViewRule} applies it.  An invalid
   * rule changes nothing, the group keeping its rule.
   *
   * @returns `{ changedFiles }`: the definition's file
   * @throws {InvalidWriteError} on `type`, `name`, `address.*` or `rule.*`
   */
  updateGlobalRule(type: GlobalType, name: string, address: GlobalRuleAddress, rule: ViewRuleText | ViewRulePatch): GlobalWriteResult {
    const group = globalGroup(globalDefinitionAt(this.globals, type, name));
    const old = globalRuleAt(group, address, 'address');
    const place = { scope: 'global', container: group.type, node: group.block.node } as const;
    const file = group.file!;
    if (group.type === 'styleGroup') {
      const patch = rule as ViewRulePatch;
      const targets = (old.node.targets as { $cstNode?: { text?: string } } | undefined)?.$cstNode?.text;
      checkRulePatch(patch, { kind: old.kind, ...(targets !== undefined && { targets }) }, place, this.viewResolver(), this.workspace, 'rule');
      const removed = new Set<object>();
      if ('targets' in patch && patch.targets !== undefined && old.node.targets) removed.add(old.node.targets as object);
      this.writeViewEdits(file, updateViewRuleEdits(this.document(file), old, patch), removed, 'targets' in patch && patch.targets !== undefined ? 'rule.targets' : 'rule');
      return { changedFiles: [file] };
    }
    const predicate = rule as ViewRuleSpec;
    checkRuleSpec(predicate, place, this.viewResolver(), this.workspace, 'rule');
    const doc = this.document(file);
    const edit = replaceViewRuleEdit(doc, old.node, (indent) => generateRule(indent, predicate, '  ', lineEndingOf(doc.fullText)));
    this.writeViewEdits(file, [edit], new Set([old.node]), ruleField(predicate));
    return { changedFiles: [file] };
  }

  /**
   * Remove the rule at `address` of the group `name` of `type`, with the
   * lines it fills.  The group's last rule is not removed (NE, INV-10:
   * LikeC4 drops an empty group silently and ignores the references to it);
   * change it with {@link updateGlobalRule} instead.
   *
   * @returns `{ changedFiles }`: the definition's file
   * @throws {InvalidWriteError} on `type`, `name` or `address.*` (the last rule of the group included)
   */
  removeGlobalRule(type: GlobalType, name: string, address: GlobalRuleAddress): GlobalWriteResult {
    const group = globalGroup(globalDefinitionAt(this.globals, type, name));
    const old = globalRuleAt(group, address, 'address');
    if (!isNonEmptyGlobal(group.type, { rules: group.rules.length - 1, targets: 0 })) {
      throw new InvalidWriteError(
        'address',
        `the rule is the last of the ${group.type === 'styleGroup' ? 'style group' : 'group'} '${name}', which LikeC4 would drop once empty (and ignore the references to it); update the rule instead`,
      );
    }
    const file = group.file!;
    this.writeViewEdits(file, [removeViewRuleEdit(this.document(file), old.node)], new Set([old.node]), 'address');
    return { changedFiles: [file] };
  }

  /**
   * Add one item to the `include` / `exclude` rule at `rule` (`{ index,
   * text? }`) of the predicate group or dynamic predicate group `name`
   * (lc4m-64 US-1), before the item at `opts.before`, else after the rule's
   * last item, as {@link addViewRuleItem} adds one.  The item is checked as
   * an item of a new rule of the group in the global scope, whether or not
   * a view uses the group: no reference to a deployment node, an instance
   * or an element through an instance; in a dynamic predicate group no
   * relation predicate and no `with` on a wildcard, `element.kind` or
   * `element.tag`.
   *
   * Checked in this order: the input form; the definition; its file is
   * editable (else `name`); the rule address, `before` and the item.
   *
   * @returns `{ changedFiles }`: the definition's file
   * @throws {InvalidWriteError} on `type` (not `predicateGroup` /
   *   `dynamicPredicateGroup`), `name` (no such group, defined more than
   *   once, not editable), `rule` (a rule without items), `rule.index` /
   *   `rule.text`, `before` / `before.index` / `before.text`, or `item`
   */
  addGlobalRuleItem(type: GlobalType, name: string, rule: GlobalRuleAddress, item: string, opts: { before?: RulePartAddress } = {}): GlobalWriteResult {
    globalTypeShape(type, 'item');
    globalNameShape(name);
    partAddressShape(rule, 'rule');
    itemTextShape(item);
    if (opts.before !== undefined) partAddressShape(opts.before, 'before');
    const { file, entry, place } = this.globalItemRule(type, name, rule, 'name', 'rule');
    return this.writeItem(file, addItemEdits(entry, item, opts.before, place));
  }

  /**
   * Patch the item at `address` — the rule address `{ index, text? }` plus
   * `item: { index, text? }` — of a rule of the predicate group or dynamic
   * predicate group `name` (lc4m-64 US-1, US-3, US-4), as
   * {@link updateViewRuleItem} patches one, checked in the global scope as
   * {@link addGlobalRuleItem} checks a new item.  A `where` patch of an
   * incomplete item is refused on `patch.where` as there.
   *
   * Checked in this order: the input form; the definition; its file is
   * editable (else `address`); the addresses; the parts.
   *
   * @returns `{ changedFiles }`: the definition's file, or none when nothing changed
   * @throws {InvalidWriteError} on `type`, `name`, `address` (not editable,
   *   a rule without items), `address.index` / `address.text`,
   *   `address.item` / `address.item.index` / `address.item.text`, `patch`,
   *   `patch.expression`, `patch.where`, `patch.where.<field>`,
   *   `patch.with`, `patch.with.<field>`, `patch.with.style`,
   *   `patch.with.style.<field>`
   */
  updateGlobalRuleItem(type: GlobalType, name: string, address: GlobalRuleItemAddress, patch: RuleItemPatch): GlobalWriteResult {
    globalTypeShape(type, 'item');
    globalNameShape(name);
    compositeAddressShape(address, 'address', 'indexed', 'item');
    itemPatchShape(patch);
    const { file, entry, place } = this.globalItemRule(type, name, address, 'address', 'address');
    return this.writeItem(file, updateItemEdits(entry, address.item, 'address.item', patch, place));
  }

  /**
   * Remove the item at `address` — the rule address `{ index, text? }` plus
   * `item: { index, text? }` — of a rule of the predicate group or dynamic
   * predicate group `name` (lc4m-64 US-1), as {@link removeViewRuleItem}
   * removes one.  The rule's only item is not removed: change the rule with
   * {@link updateGlobalRule} or remove it with {@link removeGlobalRule}.
   *
   * Checked in this order: the input form; the definition; its file is
   * editable (else `address`); the addresses.
   *
   * @returns `{ changedFiles }`: the definition's file
   * @throws {InvalidWriteError} on `type`, `name`, `address` (not editable,
   *   a rule without items), `address.index` / `address.text`,
   *   `address.item` (the rule's only item), `address.item.index` /
   *   `address.item.text`
   */
  removeGlobalRuleItem(type: GlobalType, name: string, address: GlobalRuleItemAddress): GlobalWriteResult {
    globalTypeShape(type, 'item');
    globalNameShape(name);
    compositeAddressShape(address, 'address', 'indexed', 'item');
    const { file, entry, place } = this.globalItemRule(type, name, address, 'address', 'address');
    return this.writeItem(file, removeItemEdits(entry, address.item, 'address.item', 'change the rule with updateGlobalRule or remove it with removeGlobalRule', place));
  }

  /**
   * Add one target to the `style` or `rank` rule at `rule` of the view the
   * selector `id` names, as {@link updateView} selects it, an unnamed view
   * included (lc4m-64 US-5).  `target` is the text of one target: one
   * element expression without `where`, `with` or a relation.  It goes
   * before the target at `opts.before` (`{ index, text? }` of that rule's
   * targets, empty positions not counted), else after the last target, as
   * one list element: a comma is written where the list needs one; every
   * other target and the rule body keep their bytes.
   *
   * The target is checked as {@link addViewRule} checks one target of a new
   * rule at that place: references resolving in the view (in a deployment
   * view nodes, instances, elements through an instance and model
   * elements), declared kinds and tags, no new `element.kind` /
   * `element.tag` in a deployment view.  A `rank` written as `rank same`
   * keeps one written parent of its element targets on the final list.
   *
   * Checked in this order: the input form; the view; the view's file is
   * editable (else `rule`); the rule address and kind, `before`, the target.
   *
   * @returns `{ changedFiles }`: the view's file
   * @throws {InvalidWriteError} on `id`, `rule` (not editable, a rule other
   *   than `style` / `rank`), `rule.index` / `rule.path` / `rule.text`,
   *   `before` / `before.index` / `before.text`, or `target` (not exactly
   *   one target, a check of the target at its place, `rank same`)
   */
  addViewRuleTarget(id: ViewSelector, rule: ViewRuleAddress, target: string, opts: { before?: RulePartAddress } = {}): ViewWriteResult {
    checkViewSelector(id, 'id');
    ruleAddressShape(rule, 'rule');
    targetTextShape(target);
    if (opts.before !== undefined) partAddressShape(opts.before, 'before');
    const { file, list, place } = this.viewTargetList(id, rule, 'rule');
    return this.writeItem(file, addTargetEdits(list, target, opts.before, place));
  }

  /**
   * Replace the target at `address` — a rule address plus `target: {
   * index, text? }` — of a `style` or `rank` rule of the view the selector
   * `id` names (lc4m-64 US-5) by `target`, checked as
   * {@link addViewRuleTarget} checks a new one.  Only the target's
   * expression is written: commas, comments and the rule body keep their
   * bytes.  A target already written as `target` changes nothing.
   *
   * Checked in this order: the input form; the view; the view's file is
   * editable (else `address`); the addresses; the target.
   *
   * @returns `{ changedFiles }`: the view's file, or none when nothing changed
   * @throws {InvalidWriteError} on `id`, `address` (not editable, a rule
   *   other than `style` / `rank`), `address.index` / `address.path` /
   *   `address.text`, `address.target` (`rank same`),
   *   `address.target.index` / `address.target.text`, or `target`
   */
  updateViewRuleTarget(id: ViewSelector, address: ViewRuleTargetAddress, target: string): ViewWriteResult {
    checkViewSelector(id, 'id');
    compositeAddressShape(address, 'address', 'viewRule', 'target');
    targetTextShape(target);
    const { file, list, place } = this.viewTargetList(id, address, 'address');
    return this.writeItem(file, updateTargetEdits(list, address.target, 'address.target', target, place));
  }

  /**
   * Remove the target at `address` — a rule address plus `target: { index,
   * text? }` — of a `style` or `rank` rule of the view the selector `id`
   * names (lc4m-64 US-5), with its comments and one comma; every other
   * target keeps its bytes.  The rule's only target is not removed: remove
   * the rule with {@link removeViewRule}.  A `rank same` keeps one written
   * parent on the final list.
   *
   * Checked in this order: the input form; the view; the view's file is
   * editable (else `address`); the addresses.
   *
   * @returns `{ changedFiles }`: the view's file
   * @throws {InvalidWriteError} on `id`, `address` (not editable, a rule
   *   other than `style` / `rank`), `address.index` / `address.path` /
   *   `address.text`, `address.target` (the only target, `rank same`),
   *   `address.target.index` / `address.target.text`
   */
  removeViewRuleTarget(id: ViewSelector, address: ViewRuleTargetAddress): ViewWriteResult {
    checkViewSelector(id, 'id');
    compositeAddressShape(address, 'address', 'viewRule', 'target');
    const { file, list, place } = this.viewTargetList(id, address, 'address');
    return this.writeItem(file, removeTargetEdits(list, address.target, 'address.target', 'remove the rule with removeViewRule', place));
  }

  /**
   * Add one target to the shared style at `style` (`{ index, text? }`,
   * `global style` references counted) of the `views` block at `block`
   * (lc4m-64 US-5), before the target at `opts.before`, else after the last
   * target, as {@link addViewRuleTarget} adds one.  The target is checked in
   * the scope of the block's file, as {@link addViewsBlockStyle} checks
   * one.
   *
   * Checked in this order: the input form (`block.index` an integer from 0
   * included); the block, its file editable (else `block.file`, before
   * `block.index`); the style address, `before`, the target.
   *
   * @returns `{ changedFiles }`: the block's file
   * @throws {InvalidWriteError} on `block` / `block.file` / `block.index`,
   *   `style` (a `global style` reference), `style.index` / `style.text`,
   *   `before` / `before.index` / `before.text`, or `target`
   */
  addViewsBlockStyleTarget(block: ViewsBlockAddress, style: ViewsBlockStyleAddress, target: string, opts: { before?: RulePartAddress } = {}): ViewWriteResult {
    viewsBlockAddressShape(block);
    partAddressShape(style, 'style');
    targetTextShape(target);
    if (opts.before !== undefined) partAddressShape(opts.before, 'before');
    const { file, list, place } = this.blockTargetList(block, style, 'style');
    return this.writeItem(file, addTargetEdits(list, target, opts.before, place));
  }

  /**
   * Replace the target at `address` — the shared style address plus
   * `target: { index, text? }` — of the `views` block at `block` (lc4m-64
   * US-5), as {@link updateViewRuleTarget} replaces one, checked in the
   * scope of the block's file.
   *
   * Checked in this order: the input form; the block, its file editable
   * (else `block.file`); the addresses; the target.
   *
   * @returns `{ changedFiles }`: the block's file, or none when nothing changed
   * @throws {InvalidWriteError} on `block` / `block.file` / `block.index`,
   *   `address` (a `global style` reference), `address.index` /
   *   `address.text`, `address.target.index` / `address.target.text`, or
   *   `target`
   */
  updateViewsBlockStyleTarget(block: ViewsBlockAddress, address: ViewsBlockStyleTargetAddress, target: string): ViewWriteResult {
    viewsBlockAddressShape(block);
    compositeAddressShape(address, 'address', 'indexed', 'target');
    targetTextShape(target);
    const { file, list, place } = this.blockTargetList(block, address, 'address');
    return this.writeItem(file, updateTargetEdits(list, address.target, 'address.target', target, place));
  }

  /**
   * Remove the target at `address` — the shared style address plus
   * `target: { index, text? }` — of the `views` block at `block` (lc4m-64
   * US-5), as {@link removeViewRuleTarget} removes one.  The style's only
   * target is not removed: remove the style with
   * {@link removeViewsBlockStyle}.
   *
   * Checked in this order: the input form; the block, its file editable
   * (else `block.file`); the addresses.
   *
   * @returns `{ changedFiles }`: the block's file
   * @throws {InvalidWriteError} on `block` / `block.file` / `block.index`,
   *   `address` (a `global style` reference), `address.index` /
   *   `address.text`, `address.target` (the only target),
   *   `address.target.index` / `address.target.text`
   */
  removeViewsBlockStyleTarget(block: ViewsBlockAddress, address: ViewsBlockStyleTargetAddress): ViewWriteResult {
    viewsBlockAddressShape(block);
    compositeAddressShape(address, 'address', 'indexed', 'target');
    const { file, list, place } = this.blockTargetList(block, address, 'address');
    return this.writeItem(file, removeTargetEdits(list, address.target, 'address.target', 'remove the style with removeViewsBlockStyle', place));
  }

  /**
   * Add one target to the global style `name` (`type` `style`, `at` `{}`)
   * or to the style at `at` (`{ index, text? }`) of the style group `name`
   * (`type` `styleGroup`) (lc4m-64 US-5), before the target at
   * `opts.before`, else after the last target, as {@link addViewRuleTarget}
   * adds one.  The target is checked in the global scope, as
   * {@link updateGlobalStyle} checks targets: no reference to a deployment
   * node, an instance or an element through an instance.
   *
   * Checked in this order: the input form; the definition; its file is
   * editable (else `name`); the style address, `before`, the target.
   *
   * @returns `{ changedFiles }`: the definition's file
   * @throws {InvalidWriteError} on `type` (not `style` / `styleGroup`),
   *   `name` (no such definition, defined more than once, not editable),
   *   `at` / `at.index` / `at.text`, `before` / `before.index` /
   *   `before.text`, or `target`
   */
  addGlobalTarget(type: GlobalType, name: string, at: GlobalTargetListAddress, target: string, opts: { before?: RulePartAddress } = {}): GlobalWriteResult {
    globalTypeShape(type, 'target');
    globalNameShape(name);
    globalTargetListShape(type, at, 'at');
    targetTextShape(target);
    if (opts.before !== undefined) partAddressShape(opts.before, 'before');
    const { file, list, place } = this.globalTargetList(type, name, at, 'name', 'at');
    return this.writeItem(file, addTargetEdits(list, target, opts.before, place));
  }

  /**
   * Replace the target at `address` — the list address (none for a global
   * style; `index`, `text?` of the style for a style group) plus `target: {
   * index, text? }` — of the global style or style group `name` (lc4m-64
   * US-5), as {@link updateViewRuleTarget} replaces one, checked as
   * {@link addGlobalTarget} checks a new one.
   *
   * Checked in this order: the input form; the definition; its file is
   * editable (else `address`); the addresses; the target.
   *
   * @returns `{ changedFiles }`: the definition's file, or none when nothing changed
   * @throws {InvalidWriteError} on `type`, `name`, `address` (not editable),
   *   `address.index` / `address.text`, `address.target.index` /
   *   `address.target.text`, or `target`
   */
  updateGlobalTarget(type: GlobalType, name: string, address: GlobalTargetAddress, target: string): GlobalWriteResult {
    globalTypeShape(type, 'target');
    globalNameShape(name);
    compositeAddressShape(address, 'address', type, 'target');
    targetTextShape(target);
    const { file, list, place } = this.globalTargetList(type, name, address, 'address', 'address');
    return this.writeItem(file, updateTargetEdits(list, address.target, 'address.target', target, place));
  }

  /**
   * Remove the target at `address` — the list address plus `target: {
   * index, text? }` — of the global style or style group `name` (lc4m-64
   * US-5), as {@link removeViewRuleTarget} removes one.  The list's only
   * target is not removed: change it with {@link updateGlobalTarget}.
   *
   * Checked in this order: the input form; the definition; its file is
   * editable (else `address`); the addresses.
   *
   * @returns `{ changedFiles }`: the definition's file
   * @throws {InvalidWriteError} on `type`, `name`, `address` (not editable),
   *   `address.index` / `address.text`, `address.target` (the only target),
   *   `address.target.index` / `address.target.text`
   */
  removeGlobalTarget(type: GlobalType, name: string, address: GlobalTargetAddress): GlobalWriteResult {
    globalTypeShape(type, 'target');
    globalNameShape(name);
    compositeAddressShape(address, 'address', type, 'target');
    const { file, list, place } = this.globalTargetList(type, name, address, 'address', 'address');
    return this.writeItem(file, removeTargetEdits(list, address.target, 'address.target', 'change it with updateGlobalTarget', place));
  }

  /**
   * The target list of the `style` / `rank` rule at `address` of the view
   * `id` for a target write: the view selected, its file editable (else
   * `field`), then the rule (`field.*`) and its kind (`field`).
   */
  private viewTargetList(id: ViewSelector, address: ViewRuleAddress, field: string): { file: string; list: RuleTargetList; place: TargetPlace } {
    const view = this.selectWrittenView(id);
    const file = this.viewFile(view);
    this.requireEditable(file, field);
    const rule = ruleAt(view, address, field);
    if (rule.kind !== 'style' && rule.kind !== 'rank') {
      throw new InvalidWriteError(
        field,
        `the rule at ${JSON.stringify(rule.path)} of ${viewName(view)} is ${/^[aeiou]/i.test(rule.kind) ? 'an' : 'a'} ${rule.kind} rule, which has no targets; targets belong to style and rank rules`,
      );
    }
    return {
      file,
      list: ruleTargetList(rule),
      place: {
        fullText: this.document(file).fullText,
        kind: rule.kind,
        same: rule.kind === 'rank' && rule.node.value === 'same',
        spec: { scope: 'view', view, group: rule.parent !== undefined },
        resolver: this.viewResolver(),
      },
    };
  }

  /**
   * The target list of the shared style at `address` of the `views` block
   * `block` for a target write: the block selected with its file editable
   * (`block.file` before `block.index`), then the style (`field`,
   * `field.*`).
   */
  private blockTargetList(block: ViewsBlockAddress, address: ViewsBlockStyleAddress, field: string): { file: string; list: RuleTargetList; place: TargetPlace } {
    const entry = viewsBlockAt(this.views, this.editableFiles ?? this.sources.keys(), block);
    const file = entry.file!;
    return {
      file,
      list: blockStyleListAt(entry, { index: address.index, ...(address.text !== undefined && { text: address.text }) }, field),
      place: {
        fullText: this.document(file).fullText,
        kind: 'style',
        same: false,
        spec: { scope: 'global', container: 'viewsBlock', node: entry.node },
        resolver: this.viewResolver(),
      },
    };
  }

  /**
   * The target list at `at` of the global style or style group `name` of
   * `type` for a target write: the definition selected, its file editable
   * (else `editableField`), then the list (`atField`, `atField.*`).
   */
  private globalTargetList(
    type: GlobalType, name: string, at: GlobalTargetListAddress, editableField: string, atField: string,
  ): { file: string; list: RuleTargetList; place: TargetPlace } {
    const definition = globalDefinitionAt(this.globals, type, name);
    const file = definition.file!;
    this.requireEditable(file, editableField);
    return {
      file,
      list: globalTargetListAt(definition, at, atField),
      place: {
        fullText: this.document(file).fullText,
        kind: 'style',
        same: false,
        spec: { scope: 'global', container: 'styleGroup', node: definition.block.node },
        resolver: this.viewResolver(),
      },
    };
  }

  /**
   * The predicate rule at `address` of the view `id` for an item write:
   * the view selected, its file editable (else `field`), then the rule
   * (`field.*`) and its kind (`field`).
   */
  private viewItemRule(id: ViewSelector, address: ViewRuleAddress, field: string): { file: string; entry: ViewRuleEntry & { kind: 'include' | 'exclude' }; place: ItemPlace } {
    const view = this.selectWrittenView(id);
    const file = this.viewFile(view);
    this.requireEditable(file, field);
    const rule = ruleAt(view, address, field);
    const entry = itemRule(rule, field, `the rule at ${JSON.stringify(rule.path)} of ${viewName(view)}`);
    return {
      file,
      entry,
      place: { fullText: this.document(file).fullText, type: view.type, body: view, resolver: this.viewResolver(), workspace: this.workspace },
    };
  }

  /**
   * The predicate rule at `address` of the group `name` of `type` for an
   * item write: the definition selected, its file editable (else
   * `editableField`), then the rule (`ruleField.*`) and its kind
   * (`ruleField`).
   */
  private globalItemRule(
    type: 'predicateGroup' | 'dynamicPredicateGroup', name: string, address: GlobalRuleAddress, editableField: string, ruleField: string,
  ): { file: string; entry: ViewRuleEntry & { kind: 'include' | 'exclude' }; place: ItemPlace } {
    const group = globalGroup(globalDefinitionAt(this.globals, type, name));
    const file = group.file!;
    this.requireEditable(file, editableField);
    const rule = globalRuleAt(group, address, ruleField);
    const entry = itemRule(rule, ruleField, `rule ${rule.index} of the ${GLOBAL_TYPE_NAMES[group.type]} '${group.name}'`);
    const scopeType = group.type === 'dynamicPredicateGroup' ? 'dynamic' : 'element';
    return {
      file,
      entry,
      place: { fullText: this.document(file).fullText, type: scopeType, body: { type: scopeType, scope: group.block.node }, resolver: this.viewResolver(), workspace: this.workspace },
    };
  }

  /** Write the edits of an item or target write into `file`; nothing for a write without edits. */
  private writeItem(file: string, write: ItemWrite): ViewWriteResult {
    if (write.edits.length === 0) return { changedFiles: [] };
    const before = this.document(file).fullText;
    this.writeViewEdits(file, write.edits, write.removed, write.field);
    // Edits that give the same bytes once the file's line endings are applied change nothing.
    return { changedFiles: this.document(file).fullText === before ? [] : [file] };
  }

  /**
   * Rename the global definition `name` of `type` to `newName` (US-9, D183):
   * its name and every `global predicate` / `global style` reference that
   * resolves to it — in view rules at any depth and in the shared styles of
   * `views` blocks, in every loaded file — are rewritten in one write.  A
   * reference with the same text that resolves elsewhere (a definition of
   * the other namespace, or none) is not touched.  The write is atomic: when
   * any file would not parse after its edit, or a surviving reference would
   * link to something else, no file changes (FR-003, INV-8).  Every
   * reference is paired across the write (P15): the rewritten ones under
   * their new text and target, the ones inside the definition under its new
   * frame, the others as they are.
   *
   * @returns `{ changedFiles }`, in load order
   * @throws {InvalidWriteError} on `type`, `name` (no such definition, or
   *   defined more than once in its namespace) or `newName` (not one
   *   identifier, used in its namespace — the old name included —, or an
   *   edit a file would not parse)
   */
  renameGlobal(type: GlobalType, name: string, newName: string): GlobalWriteResult {
    const definition = globalDefinitionAt(this.globals, type, name);
    checkGlobalName(definition.type, newName, this.globals, 'newName');
    const namespace = GLOBAL_NAMESPACE[definition.type];
    const edits = new Map<string, TextEdit[]>();
    const rewrite = (file: string, offset: number, end: number): void => {
      const list = edits.get(file);
      if (list) list.push({ offset, end, newText: newName });
      else edits.set(file, [{ offset, end, newText: newName }]);
    };
    const own = globalNameNode(definition);
    rewrite(definition.file!, own.offset, own.end);
    for (const entry of this.referenceCatalogue().toGlobal(namespace, name)) {
      if (entry.offset === undefined) throw new Error(`Internal error: the reference to '${name}' in '${entry.file}' has no position`);
      rewrite(entry.file, entry.offset, entry.offset + entry.text.length);
    }
    const inserted = new Map([...edits].map(([file, fileEdits]) => [file, insertedRanges(this.document(file).fullText, fileEdits)]));
    const oldTarget = `global:${namespace}:${name}`;
    const oldFrame = `global:${definition.type}:${name}#`;
    const pairing: PairingOptions = {
      // (a) a rewritten reference has the new text; (b) a reference inside the definition has its new frame.
      expectedPrefix: (record) =>
        referencePrefix(
          record.file,
          record.frames.map((frame) => (frame.startsWith(oldFrame) ? `global:${definition.type}:${newName}#${frame.slice(oldFrame.length)}` : frame)),
          record.role,
          record.target?.key === oldTarget ? newName : record.text,
        ),
      expectedTarget: (record) => (record.target!.key === oldTarget ? `global:${namespace}:${newName}` : record.target!.key),
    };
    const before = this.referenceSnapshot();
    const snapshot = this.snapshot();
    try {
      let changedFiles: string[] = [];
      refusedOn('newName', () => {
        changedFiles = this.applyEditGroups(edits, 'newName');
      });
      this.rejectChangedReferences(before, inserted, name, { field: 'newName', action: `renaming '${name}' to '${newName}'` }, pairing);
      return { changedFiles };
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
  }

  /**
   * Remove the global definition `name` of `type` (US-9, D183).  The
   * `global predicate` / `global style` references that resolve to it — in
   * view rules at any depth and in the shared styles of `views` blocks,
   * whether the block declares views or not — reject the removal by
   * default, listed in a {@link ReferencedRemovalError} on `name` (each with
   * its view, or its `viewsBlock` for a shared style).  With
   * `cascade: true` every referring rule and shared style is removed, and a
   * `group` it empties goes with it.  A removal that would leave a view
   * without its last content-producing statement is rejected in both modes:
   * a `global predicate` to a non-empty group counts as content (CP).  The
   * write is atomic over every file.
   *
   * @returns `{ changedFiles }` and, with `cascade`, the references removed
   * @throws {InvalidWriteError} on `type` or `name` (no such definition, or defined more than once in its namespace)
   * @throws {ReferencedRemovalError} on `name` for a removal the references reject
   */
  removeGlobal(type: GlobalType, name: string, options: RemoveOptions = {}): GlobalWriteResult & { cascaded?: CascadedReference[] } {
    const definition = globalDefinitionAt(this.globals, type, name);
    const cascade = options.cascade === true;
    const listed = new Map<CatalogueEntry, boolean>();
    for (const entry of this.referenceCatalogue().toGlobal(GLOBAL_NAMESPACE[definition.type], name)) {
      listed.set(entry, !entry.unmodelled && entry.statementClass === 'rule' && entry.containers.length > 0);
    }
    // Global names are not in the inventory of unmodelled names: only the catalogued references are listed.
    const { plan, cascaded } = this.settleRemoval(listed, new Set(), {
      field: 'name',
      subject: `the ${GLOBAL_TYPE_NAMES[definition.type]} '${name}'`,
      cascade,
      instanceIds: new Map(),
    });
    const before = this.referenceSnapshot(new Set([definition.node, ...(plan?.removed ?? [])]));
    const snapshot = this.snapshot();
    try {
      refusedOn('name', () => this.applyRemovalGroups([{ file: definition.file, node: definition.node }], plan, 'name'));
      this.rejectChangedReferences(before, new Map(), name, { field: 'name', action: `removing the ${GLOBAL_TYPE_NAMES[definition.type]}` });
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
    const changedFiles = [...this.sources.keys()].filter((file) => this.sources.get(file) !== snapshot.sources.get(file));
    return cascade ? { changedFiles, cascaded } : { changedFiles };
  }

  /** Check and write the new definition `spec` into the `global` block chosen for `file` (P10). */
  private addGlobalDefinition(spec: GlobalDefinitionSpec, file: string | undefined, block?: BlockAddress): GlobalWriteResult {
    checkGlobalName(spec.type, spec.name, this.globals);
    const placement = this.additionPlacement('global', file, block);
    const doc = this.document(placement.file);
    checkGlobalDefinition(spec, (placement.block ?? doc.ast) as ViewAstNode, this.globals, this.viewResolver(), this.workspace);
    if (block) this.checkDestinationSyntax(placement.file, file !== undefined);
    const edit = blockInsertEdit('global', doc, placement, (indent) => generateGlobalDefinition(indent, spec));
    this.writeViewEdits(placement.file, [edit], new Set(), 'name', undefined, undefined, destinationField(block !== undefined, file !== undefined, 'name'));
    return { changedFiles: [placement.file] };
  }

  /** Create a contributing flow of steps, chains and nested flows at a written statement boundary. */
  addViewFlow(id: ViewSelector, path: number[], flow: ViewAuthoredFlowSpec): ViewWriteResult {
    const view = this.selectDynamicView(id);
    checkFlowPath(path, 'path');
    checkViewFlowSpec(flow);
    return this.writeAuthoredStatement(view, { kind: 'flow', statement: flow }, path, 'flow');
  }

  /** Insert an alternative branch or try handler containing steps, chains and nested flows. */
  addViewFlowPart(id: ViewSelector, path: number[], part: ViewAuthoredFlowPartSpec): ViewWriteResult {
    const view = this.selectDynamicView(id);
    checkFlowPath(path, 'path');
    checkViewFlowPartSpec(part);
    let parent: ViewStepStatementEntry;
    let index: number;
    if (part.keyword === 'catch' || part.keyword === 'finally') {
      parent = stepAt(view, { path }, '', 'written').statement;
      if (parent.keyword !== 'try') throw new InvalidWriteError('path', 'a handler needs the address of a try');
      if (parent.parts.some(({ keyword }) => keyword === part.keyword)) {
        throw new InvalidWriteError('part.keyword', `the try already has a ${part.keyword}`);
      }
      index = part.keyword === 'catch' ? 1 : parent.parts.length;
    } else {
      const boundary = stepBoundary(view, path, 'path');
      if (boundary.kind !== 'branches') throw new InvalidWriteError('path', 'expected a branch boundary inside an alt');
      parent = boundary.parent;
      index = boundary.index;
    }
    const doc = this.document(this.viewFile(view));
    const chains: AuthoredChainLocation[] = [];
    const render = renderViewFlowPart({
      view, resolver: this.viewResolver(), workspace: this.workspace, eol: lineEndingOf(doc.fullText), chains,
    }, part);
    return this.writeFlowInsertion(view, [...parent.path, index], flowPartInsertionEdits(doc, parent, index, render), 'part', 'part', chains);
  }

  /**
   * Move a branch or handler within one named dynamic view. The addresses
   * refer to the written view before the move. `from` takes a part's
   * `{ path, text? }`. For a branch, `to` selects a branch boundary in an
   * alternative. Either adjacent boundary in its own alternative is a
   * no-op. For a catch or finally, `to` is another try without a handler
   * of the same keyword. Comments belonging to the part move with it.
   *
   * Rejected without changes: an invalid selector or read-only file
   * (`id` or a selector field), an invalid source or a source that would
   * lose its contribution (`from` or its address field), a stale guard
   * (`text`), and an invalid destination, loss of moved contribution,
   * invalid activated content or a rejected edit (`to` or `to[i]`).
   *
   * @returns Changed files and any implicit cleanup at pre-edit paths.
   */
  moveViewFlowPart(id: ViewSelector, from: ViewFlowAddress, to: number[]): ViewFlowPartMoveResult {
    const view = this.selectDynamicView(id);
    const file = this.viewFile(view);
    this.requireEditable(file, 'id');
    checkFlowAddress(from, 'from');
    checkFlowPath(to, 'to');
    let part: ViewStepBlockPart;
    try {
      part = stepPartAt(view, from, 'from');
    } catch (error) {
      if (error instanceof InvalidWriteError && error.field !== 'text') throw new InvalidWriteError('from', error.detail);
      throw error;
    }
    const movable = part.parent.keyword === 'alt'
      ? ['when', 'if', 'else'].includes(part.keyword)
      : part.keyword === 'catch' || part.keyword === 'finally';
    if (!part.span || !movable) throw new InvalidWriteError('from', 'expected a complete branch or handler');
    const target = this.flowPartMoveDestination(view, part, to);
    if (target === undefined) return { changedFiles: [] };
    const { parent, index } = target;
    const doc = this.document(file);
    const resolver = this.viewResolver();
    const plan = planFlowRemoval(view, new Set([part]), resolver, 'from', { parent, entry: part });
    for (let ancestor: ViewStepParent | undefined = parent; ancestor; ancestor = ancestor.parent) {
      if (plan.removed.has(ancestor)) throw new InvalidWriteError('to', 'cleanup would remove the destination');
    }
    const anchor = parent.parts.slice(index).find((entry) => !plan.removed.has(entry));
    const path = [...pathAfterFlowRemoval(view, parent, plan.removed), keptBefore(parent.parts, index, plan.removed)];
    const transfer = partTransfer(doc, part);
    const outer = outerFlowRemovals(plan.removed);
    const cuts = outer[0] === part ? [transfer.removal]
      : removalEditsForRanges(doc.fullText, outer.map((node) => flowRemoval(node, 'from')));
    let rendered: CarriedStep['rendered'];
    const edits = movedPartInsertionEdits(doc, parent, anchor, (indent) => (rendered = transfer.render(indent)).text, cuts);
    this.writeViewEdits(file, edits, new Set(), 'to', undefined, () => {
      const pairing = this.pairTransferredSteps(view, resolver, [{
        statement: part, path, rendered, sameParent: part.parent === parent, field: 'to', branch: true,
      }]);
      this.validateActivatedViewSteps(view, resolver, 'to', (entry) => {
        for (let ancestor: ViewStepParent | undefined = entry; ancestor; ancestor = ancestor.parent) {
          if (plan.removed.has(ancestor)) return undefined;
        }
        // Only addresses under the destination's part list share the insertion prefix.
        return pathIncludingInsertion(pathAfterFlowRemoval(view, entry, plan.removed), path);
      });
      return pairing;
    });
    return { changedFiles: [file], ...(plan.ledger.length > 0 && { implicitFlowRemovals: plan.ledger }) };
  }

  private flowPartMoveDestination(
    view: ViewDeclaration, source: ViewStepBlockPart, to: number[],
  ): { parent: ViewStepStatementEntry; index: number } | undefined {
    let parent: ViewStepStatementEntry;
    let index: number;
    if (source.parent.keyword === 'alt') {
      const boundary = stepBoundary(view, to, 'to', 'written', 'to');
      if (boundary.kind !== 'branches') throw new InvalidWriteError('to', 'expected a branch boundary inside an alt');
      if (isOwnBoundary(source.path, to)) return undefined;
      parent = boundary.parent;
      index = boundary.index;
    } else {
      try {
        parent = stepAt(view, { path: to }, 'to', 'written').statement;
      } catch (error) {
        if (error instanceof InvalidWriteError) throw new InvalidWriteError('to', error.detail);
        throw error;
      }
      if (parent.keyword !== 'try' || parent === source.parent) {
        throw new InvalidWriteError('to', 'expected another try as the handler destination');
      }
      if (parent.parts.some((part) => part.keyword === source.keyword)) {
        throw new InvalidWriteError('to', 'the destination already has a ' + source.keyword);
      }
      const finallyIndex = parent.parts.findIndex((part) => part.keyword === 'finally');
      index = source.keyword === 'catch' && finallyIndex !== -1 ? finallyIndex : parent.parts.length;
    }
    for (let ancestor: ViewStepParent | undefined = parent; ancestor; ancestor = ancestor.parent) {
      if (ancestor === source) throw new InvalidWriteError('to', 'the destination is inside the moved part');
    }
    return { parent, index };
  }

  /** Set or clear a flow title. For a try, the title belongs to its primary part. */
  updateViewFlow(id: ViewSelector, address: ViewFlowAddress, patch: ViewFlowTitlePatch): ViewWriteResult {
    const view = this.selectDynamicView(id);
    checkFlowAddress(address);
    const { statement } = stepAt(view, address, '', 'written');
    if (!statement.keyword) throw new InvalidWriteError('address', 'expected a flow statement');
    const node = statement.keyword === 'try' ? statement.parts[0]?.node : statement.node;
    if (!node) throw new InvalidWriteError('address', 'the try has no recovered primary part');
    return this.patchFlowTitle(view, node, statement.keyword, patch);
  }

  /** Set or clear the title of the exact branch or try part selected by address. */
  updateViewFlowPart(id: ViewSelector, address: ViewFlowAddress, patch: ViewFlowTitlePatch): ViewWriteResult {
    const view = this.selectDynamicView(id);
    checkFlowAddress(address);
    const part = stepPartAt(view, address, 'address');
    return this.patchFlowTitle(view, part.node, part.keyword, patch);
  }

  private patchFlowTitle(view: ViewDeclaration, node: ViewAstNode, keyword: string, patch: ViewFlowTitlePatch): ViewWriteResult {
    const file = this.viewFile(view);
    this.requireEditable(file, 'id');
    checkFlowTitlePatch(patch);
    const edits = flowTitleEdits(this.document(file), node, keyword, patch.title);
    if (edits.length === 0) return { changedFiles: [] };
    this.writeViewEdits(file, edits, new Set(), 'patch.title');
    return { changedFiles: [file] };
  }

  private insertAuthoredStatement(
    view: ViewDeclaration, render: (indent: string) => string, insertion: StepInsertion, path: number[],
    field: string, kind: 'step' | 'chain' | 'flow', chains: readonly AuthoredChainLocation[] = [],
  ): ViewWriteResult {
    const doc = this.document(this.viewFile(view));
    return this.writeFlowInsertion(view, path, insertStepEdits(doc, view, insertion, render), field, kind, chains);
  }

  private writeAuthoredStatement(
    view: ViewDeclaration,
    authored: { kind: 'step'; statement: ViewStepSpec } | { kind: 'chain'; statement: ViewChainSpec } |
      { kind: 'flow'; statement: ViewAuthoredFlowSpec },
    path: number[] | undefined, field: string,
  ): ViewWriteResult {
    const insertion = stepInsertion(view, path, 'path', 'written');
    const resolver = this.viewResolver();
    const doc = this.document(this.viewFile(view));
    const eol = lineEndingOf(doc.fullText);
    const chains: AuthoredChainLocation[] = [];
    let render: (indent: string) => string;
    if (authored.kind === 'flow') {
      render = renderViewFlow({ view, resolver, workspace: this.workspace, eol, chains },
        authored.statement, field, insertion.container?.keyword);
    } else if (authored.kind === 'chain') {
      const hops = checkViewChain(view, authored.statement, resolver, this.workspace, field);
      chains.push({ path: [], field });
      render = renderViewChain(hops, eol);
    } else {
      render = stepText(checkViewStep(view, authored.statement, resolver, this.workspace, field), eol);
    }
    return this.insertAuthoredStatement(view, render, insertion, path ?? [view.steps.length], field, authored.kind, chains);
  }

  /** Validate placement in the staged source and any existing leaf activated by the insertion. */
  private writeFlowInsertion(
    view: ViewDeclaration, path: number[], edits: TextEdit[], field: string, kind: 'step' | 'chain' | 'flow' | 'part',
    chains: readonly AuthoredChainLocation[],
  ): ViewWriteResult {
    const file = this.viewFile(view);
    const before = this.viewResolver();
    this.writeViewEdits(file, edits, new Set(), field, undefined, () => {
      const updated = this.selectDynamicView(view.id!);
      const resolver = this.viewResolver();
      const presence = resolver.stepContribution(updated);
      const inserted = kind === 'part'
        ? stepPartAt(updated, { path }, field)
        : stepAt(updated, { path }, field, 'written').statement;
      let activationField = field;
      for (const chain of chains) {
        const entry = stepAt(updated, { path: [...path, ...chain.path] }, chain.field, 'written').statement;
        if (entry.form !== 'chain' || !presence.intrinsic(entry)) {
          throw new InvalidWriteError(chain.field, 'the authored chain does not contribute');
        }
        if (activationField === field && presence.effective(entry)) activationField = chain.field;
      }
      if ((kind === 'flow' || kind === 'part') && !presence.effective(inserted)) {
        throw new InvalidWriteError(field, 'the authored flow or part does not contribute in this body');
      }
      this.validateActivatedViewSteps(view, before, activationField, (entry) => pathIncludingInsertion(entry.path, path));
      return {};
    });
    return { changedFiles: [file] };
  }

  private validateActivatedViewSteps(
    view: ViewDeclaration, before: ViewReferenceResolver, field: string,
    candidatePath: (entry: ViewStepStatementEntry) => number[] | undefined = (entry) => entry.path,
  ): void {
    const oldPresence = before.stepContribution(view);
    const updated = this.selectDynamicView(view.id!);
    const resolver = this.viewResolver();
    const presence = resolver.stepContribution(updated);
    const visit = (entry: ViewStepParent): void => {
      if ('form' in entry && entry.segments.length && !oldPresence.effective(entry)) {
        const path = candidatePath(entry);
        if (!path) return;
        const leaf = stepAt(updated, { path }, field, 'written').statement;
        if (presence.effective(leaf) || (presence.activeContext(leaf) && !oldPresence.activeContext(entry))) {
          checkActivatedStep(leaf, updated, resolver, this.workspace, field);
        }
      }
      entry.statements.forEach(visit);
      if ('form' in entry) entry.parts.forEach(visit);
    };
    view.steps.forEach(visit);
  }

  /**
   * Add a step to the named dynamic view `id` (US-9), written as a single
   * step statement: `source -> target`, `source -[kind]-> target` or
   * `source .kind target`, and `target <- source` for a backward step (D36),
   * with its title after the target and the other fields in its body.
   *
   * `opts.path` is the insertion boundary (D24): `[i]` before top-level
   * statement `i` (`[n]` after the last one). Use the same boundary index
   * in any nested statement body. By default the step goes
   * right after the last top-level step statement.  A declaration without a
   * body gets one.
   *
   * Rejected, with nothing changed: an `id` that names no view, an unnamed
   * view, a view declared more than once or a view that is not a dynamic view
   * (`id`); an endpoint that does not
   * resolve in the view's document — a name unique there, or qualified
   * (`step.source`, `step.target`); endpoints that are a parent and its
   * descendant (`step.target`); an undeclared kind, or a
   * kind on a backward step, which no connector writes (`step.kind`); a
   * `navigateTo` that is not a dynamic view (`step.navigateTo`); an invalid
   * style value (`step.color`, `step.line`, `step.head`, `step.tail`); a
   * path that does not name a statement boundary
   * (`path`).
   *
   * @returns `{ changedFiles }`: the view's file
   */
  addViewStep(id: ViewSelector, step: ViewStepSpec, opts: { path?: number[] } = {}): ViewWriteResult {
    const view = this.selectDynamicView(id);
    checkStepOptions(opts);
    checkStructuredStep(step, 'step');
    return this.writeAuthoredStatement(view, { kind: 'step', statement: step }, opts.path, 'step');
  }

  /**
   * Add one chain to a named dynamic view. Give two or more `segments`, with
   * `source` on the first and `target` on every segment. Later sources are the
   * preceding targets. Step fields are optional and LikeC4 computes direction.
   *
   * `opts.path` selects a written statement boundary, including in a flow or
   * part. By default the chain follows the last top-level statement. A view
   * declared without a body gets one.
   *
   * Rejected with no changes: an invalid selector (`id` or its nested field),
   * options (`opts` or its nested field), or boundary (`path`, `path[i]`);
   * malformed input or an invalid hop (`chain`, `chain.segments` or the
   * offending nested field); a chain that cannot contribute or would activate
   * invalid content, or a rejected file write (`chain`).
   *
   * @returns `{ changedFiles }` containing the view's file.
   */
  addViewChain(id: ViewSelector, chain: ViewChainSpec, opts: { path?: number[] } = {}): ViewWriteResult {
    const view = this.selectDynamicView(id);
    checkStepOptions(opts);
    if (opts.path !== undefined) checkFlowPath(opts.path, 'path');
    checkViewChainSpec(chain, 'chain');
    return this.writeAuthoredStatement(view, { kind: 'chain', statement: chain }, opts.path, 'chain');
  }

  /**
   * Insert a hop at boundary `at` of the chain addressed by `{ path, text? }`.
   * At boundary zero give `segment.source` as well as `segment.target`.
   * At later boundaries the previous hop's target is the new hop's source.
   * The next hop, when present, starts at the new target and keeps its text.
   *
   * Rejected without changes: an invalid view or a read-only file (`id` or
   * its selector field), a malformed address, stale guard or a dropped chain
   * (`address`, `path`, `text` or `address.<field>`), or an invalid new hop
   * (`segment` or `segment.<field>`). `at` reports an invalid boundary, an
   * invalid rebound hop, a change in a surviving hop's direction or
   * contribution, invalid activated content, or a rejected file edit.
   *
   * @returns `{ changedFiles }` containing the view's file.
   */
  addViewChainSegment(
    id: ViewSelector, address: ViewChainAddress, at: number, segment: ViewChainFirstSegmentSpec | ViewChainSegmentSpec,
  ): ViewWriteResult {
    const view = this.selectDynamicView(id);
    const file = this.viewFile(view);
    this.requireEditable(file, 'id');
    checkChainAddress(address);
    const resolver = this.viewResolver();
    const { statement } = stepAt(view, address, '', 'written');
    this.requireIntrinsicChain(view, resolver, statement);
    if (!Number.isInteger(at) || at < 0 || at > statement.segments.length) {
      throw new InvalidWriteError('at', 'expected a hop boundary from 0 through the chain length');
    }
    let source: string;
    if (at === 0) {
      checkChainSegmentInput(segment, 'segment', true);
      source = segment.source;
    } else {
      checkChainSegmentInput(segment, 'segment', false);
      source = resolveFqnRef(writtenStep(statement.segments[at - 1]!.node).right.modelElement);
    }
    const checked = checkForwardViewHop(view, segment, source, resolver, this.workspace, 'segment');
    const following = statement.segments[at];
    if (following) this.checkReboundChainHop(view, resolver, checked.target, following.node, 'at');
    const edit = insertHopEdits(this.document(file), statement, at, checked);
    return this.writeChainHopEdits(view, resolver, statement, edit, 'at', 'at', (index) => index < at ? index : index + 1);
  }

  /**
   * Remove one addressed hop from a chain, keeping the remaining hops in
   * order. Removing hop zero keeps its target as the new first source.
   * Removing a middle hop connects its former source to the next target.
   * When one hop remains it is written as a single forward step.
   *
   * Rejected without changes: an invalid view selector (`id` or its
   * nested field), malformed address or a dropped chain (`address` or its
   * nested field), a non-chain statement or unknown path (`path`), a stale
   * guard (`text`), or an invalid hop selection (`segment`). `segment`
   * also reports an invalid rebound hop, changed direction or contribution
   * of a surviving hop, or invalid activated content. A rejected file edit
   * or change to a surviving kind binding is reported on `address`.
   *
   * @returns `{ changedFiles }` containing the view's file.
   */
  removeViewChainSegment(id: ViewSelector, address: ViewChainSegmentAddress): ViewWriteResult {
    const view = this.selectDynamicView(id);
    checkHopAddress(address);
    const { path, segment: index } = address;
    const { statement } = stepAt(view, { path }, '', 'written');
    if (statement.form !== 'chain') throw new InvalidWriteError('path', 'expected the address of a chain');
    stepAt(view, address, '', 'written');
    const resolver = this.viewResolver();
    this.requireIntrinsicChain(view, resolver, statement);
    const following = statement.segments[index + 1];
    if (index > 0 && following) {
      const preceding = writtenStep(statement.segments[index - 1]!.node);
      this.checkReboundChainHop(view, resolver, resolveFqnRef(preceding.right.modelElement), following.node, 'segment');
    }
    const edit = removeHopEdits(statement, index);
    const oldKinds = survivingHopKinds(statement, this.workspace);
    const file = this.viewFile(view);
    const carry = carryLocations(new Map([[file, copiedFileRanges(this.document(file).fullText, edit.edits)]]));
    const map = (oldIndex: number) => oldIndex === index ? undefined : oldIndex < index ? oldIndex : oldIndex - 1;
    return this.writeChainHopEdits(view, resolver, statement, edit, 'address', 'segment', map, (updated) => {
      const kinds = survivingHopKinds(updated, this.workspace);
      for (const [oldIndex, old] of oldKinds.entries()) {
        const next = map(oldIndex);
        if (next === undefined) continue;
        const current = kinds[next];
        if (!current || old.kind !== current.kind || old.kindForm !== current.kindForm ||
            !sameReferenceLocation(old.declaration, current.declaration, carry)) {
          throw new InvalidWriteError('address', 'a surviving hop would change its kind binding');
        }
      }
    });
  }

  private requireIntrinsicChain(view: ViewDeclaration, resolver: ViewReferenceResolver, statement: ViewStepStatementEntry): void {
    if (statement.form !== 'chain') throw new InvalidWriteError('path', 'expected the address of a chain');
    if (!resolver.stepContribution(view).intrinsic(statement)) {
      throw new InvalidWriteError('address', 'the chain does not contribute on its own');
    }
  }

  private checkReboundChainHop(
    view: ViewDeclaration, resolver: ViewReferenceResolver, source: string, node: ViewAstNode, field: string,
  ): void {
    try {
      checkWrittenHop(view, source, node, resolver, this.workspace, field);
    } catch (error) {
      if (error instanceof InvalidWriteError) throw new InvalidWriteError(field, error.detail);
      throw error;
    }
  }

  private writeChainHopEdits(
    view: ViewDeclaration, resolver: ViewReferenceResolver, statement: ViewStepStatementEntry,
    edit: StepUpdate, field: string, hopField: string, map: (oldIndex: number) => number | undefined,
    validate?: (updated: ViewStepStatementEntry) => void,
  ): ViewWriteResult {
    const file = this.viewFile(view);
    const before = chainHopState(view, resolver, statement);
    this.writeViewEdits(file, edit.edits, edit.removed, field, undefined, () => {
      const updated = this.selectDynamicView(view.id!);
      const after = stepAt(updated, { path: statement.path }, field, 'written').statement;
      validate?.(after);
      checkSurvivingHops(before, chainHopState(updated, this.viewResolver(), after), map, hopField);
      this.validateActivatedViewSteps(view, resolver, hopField);
      return {};
    });
    return { changedFiles: [file] };
  }

  /**
   * Patch the step at `address` of the named dynamic view `id` in place
   * (US-10): a single step (`{ path, text? }`) or one segment of a chain
   * (`{ path, segment, text? }`).  Each field of `patch` replaces the step's
   * value — `null` removes an optional one (`kind`, `title`, a body string,
   * `navigateTo`, a style field) — and only the tokens it concerns are
   * rewritten: the references, the connector, the inline title, one body
   * property.  `source`, `target` and `direction` are meant as for
   * {@link LikeC4Mutator.addViewStep}; turning a step backward writes it
   * `target <- source`.
   *
   * On a segment of a chain only the title, the kind, body strings,
   * `navigateTo` and style change: its endpoints and direction belong to the
   * chain (D31).  A step that would end up backward with a kind is rejected
   * (D38), unless the same patch removes the kind or makes it forward.
   *
   * Rejected, with nothing changed: `id` as for {@link LikeC4Mutator.addViewStep}, a view that is not a dynamic view included; a
   * path that is not a step or chain, or a `text` that does not match
   * (`path`, `segment`, `text`); a patched value as `addViewStep` rejects
   * it, on `patch.<field>`; an endpoint or direction change on a chain
   * segment (`patch.<field>`).
   *
   * @returns `{ changedFiles }`: the view's file, or none when nothing changed
   */
  updateViewStep(id: ViewSelector, address: ViewStepAddress, patch: ViewStepPatch): ViewWriteResult {
    const view = this.selectDynamicView(id);
    const file = this.viewFile(view);
    this.requireEditable(file, 'id');
    const { statement, segment } = stepAt(view, address, '', 'written');
    if (statement.form !== 'step' && statement.form !== 'chain') {
      throw new InvalidWriteError('path', `${JSON.stringify(address.path)} is a ${statement.form === 'parallel' ? 'par' : (statement.keyword ?? 'stage-6')} block, not a step`);
    }
    if (statement.form === 'chain' && !segment) {
      throw new InvalidWriteError('segment', `${JSON.stringify(address.path)} is a chain of ${statement.segments.length} segments: address one segment by its number`);
    }
    checkStructuredStep(patch, 'patch', true);
    const node = (segment ?? statement.segments[0]!).node;
    const step = writtenStep(node);
    const text = (ref: { $cstNode?: { text?: string } } | undefined): string => ref?.$cstNode?.text ?? '';
    const left = step.left ? text(step.left) : undefined;
    const right = text(step.right);
    // The current interaction in LikeC4's sense; a later chain segment goes from the previous one's target.
    const previous = node.source as { target?: { $cstNode?: { text?: string } } } | undefined;
    const source = left === undefined ? text(previous?.target) : step.backward ? right : left;
    const target = left === undefined ? right : step.backward ? left : right;
    const direction = step.backward ? 'backward' : 'forward';

    if (statement.form === 'chain') {
      const changed = { source: patch.source !== undefined && patch.source !== source, target: patch.target !== undefined && patch.target !== target, direction: patch.direction !== undefined && patch.direction !== direction };
      for (const key of ['source', 'target', 'direction'] as const) {
        if (changed[key]) {
          throw new InvalidWriteError(
            `patch.${key}`,
            `segment ${segment!.segment} belongs to the chain at ${JSON.stringify(address.path)}: its endpoints and direction are the chain's; only its title, kind, body strings, navigateTo and style can change`,
          );
        }
      }
    }
    const final = {
      source: patch.source ?? source,
      target: patch.target ?? target,
      direction: patch.direction ?? direction,
      kind: patch.kind === null ? undefined : (patch.kind ?? step.kind),
      kindForm: patch.kindForm ?? step.kindForm ?? 'bracket',
    } as const;
    if (patch.kindForm !== undefined && final.kind === undefined) {
      throw new InvalidWriteError('patch.kindForm', 'the step has no kind to write in that form');
    }
    const patched = new Set(Object.keys(patch).filter((key) => (patch as Record<string, unknown>)[key] !== undefined));
    const values = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== null && value !== undefined));
    const checked = checkViewStep(
      view,
      { ...values, source: final.source, target: final.target, direction: final.direction, ...(final.kind !== undefined && { kind: final.kind, kindForm: final.kindForm }) },
      this.viewResolver(),
      this.workspace,
      'patch',
      patched,
    );
    const backward = final.direction === 'backward';
    const update = updateStepEdits(this.document(file), node, patch, {
      ...(left !== undefined && { left: backward ? checked.target : checked.source }),
      right: left === undefined ? right : backward ? checked.source : checked.target,
      backward: left !== undefined && backward,
      ...(final.kind !== undefined && { kind: final.kind }),
      kindForm: final.kindForm,
    });
    if (update.edits.length === 0) return { changedFiles: [] };
    const before = this.viewResolver();
    this.writeViewEdits(file, update.edits, update.removed, 'patch', undefined, () => {
      this.validateActivatedViewSteps(view, before, 'patch');
      return {};
    });
    return { changedFiles: [file] };
  }

  /**
   * Move a written step, chain or whole flow within a dynamic view. Paths
   * are relative to the pre-edit tree. The final index of `to` selects an
   * insertion boundary, including append. The boundaries immediately
   * before and after a statement at its current position are no-ops.
   *
   * A whole misplaced branch can use a branch-list boundary in an alt.
   * Destination placement and newly activated steps are checked on `to`.
   * Extraction that would strand contributing content fails on `from`.
   * Implicit cleanup reports the original paths, including the legacy
   * `removedParallelBlocks` result.
   */
  moveViewStep(id: ViewSelector, from: ViewStepAddress, to: number[]): ViewStepWriteResult {
    const view = this.selectDynamicView(id);
    const file = this.viewFile(view);
    this.requireEditable(file, 'id');
    const source = this.statementAddress(view, from, 'from', 'written').statement;
    const destination = stepBoundary(view, to, 'to', 'written', 'to');
    const parent = destination.parent;
    if (destination.kind === 'try-parts') throw new InvalidWriteError('to', 'a try part boundary does not accept a statement');
    if (destination.kind === 'statements' && isOwnBoundary(source.path, to)) return { changedFiles: [], removedParallelBlocks: [] };
    if (parent && source.path.length <= parent.path.length && source.path.every((index, i) => index === parent.path[i])) {
      throw new InvalidWriteError('to', `${JSON.stringify(to)} lies inside the moved statement at ${JSON.stringify(source.path)}`);
    }
    const sameParent = source.parent === parent;
    if (source.form === 'parallel' && parent && 'form' in parent && parent.form === 'parallel' && !sameParent) {
      throw new InvalidWriteError('to', `${JSON.stringify(to)} is inside a par block: a par block cannot go into a par block (LikeC4: Nested parallel blocks are not allowed)`);
    }
    let branch: ViewStepBlockPart | undefined;
    if (destination.kind === 'branches') {
      const keyword = source.keyword;
      if (keyword !== 'if' && keyword !== 'when' && keyword !== 'else') {
        throw new InvalidWriteError('to', 'only a misplaced branch can go into an alternative branch list');
      }
      branch = { keyword, parent: destination.parent, node: source.node, path: to, statements: source.statements };
    }
    const doc = this.document(file);
    const resolver = this.viewResolver();
    const selected = new Set<ViewStepParent>([source]);
    const plan = planFlowRemoval(view, selected, resolver, 'from', parent && { parent, entry: branch ?? source });
    const transfer = stepTransfer(doc, source);
    const outer = outerFlowRemovals(plan.removed);
    const cuts = outer[0] === source ? [transfer.removal]
      : removalEditsForRanges(doc.fullText, outer.map((node) => flowRemoval(node, 'from')));
    let rendered: CarriedStep['rendered'];
    const render = (indent: string) => (rendered = transfer.render(indent)).text;
    let path: number[];
    let edits: TextEdit[];
    if (destination.kind === 'branches') {
      const { parent, entries, index } = destination;
      const before = entries.slice(index).find((entry) => !plan.removed.has(entry));
      const boundary = before ? entries.indexOf(before) : entries.length;
      path = [...pathAfterFlowRemoval(view, parent, plan.removed), keptBefore(entries, index, plan.removed)];
      edits = flowPartInsertionEdits(doc, parent, boundary, render, cuts);
    } else {
      const target = stepBoundaryAfterRemoval(view, {
        container: destination.parent, before: destination.entries[destination.index],
      }, plan.removed);
      path = target.path;
      edits = insertStepEdits(doc, view, target.insertion, render, cuts);
    }
    this.writeViewEdits(file, edits, new Set(), 'to', undefined, () => {
      const pairing = this.pairTransferredSteps(view, resolver, [{ statement: source, path, sameParent, field: 'to', branch: branch !== undefined, rendered }]);
      this.validateActivatedViewSteps(view, resolver, 'to', (entry) => {
        for (let ancestor: ViewStepParent | undefined = entry; ancestor; ancestor = ancestor.parent) {
          if (plan.removed.has(ancestor)) return undefined;
        }
        return pathIncludingInsertion(pathAfterFlowRemoval(view, entry, plan.removed), path);
      });
      return pairing;
    });
    return {
      changedFiles: [file], removedParallelBlocks: parallelRemovalPaths(plan.ledger),
      ...(plan.ledger.length > 0 && { implicitFlowRemovals: plan.ledger }),
    };
  }

  /**
   * Remove the step statement at `address` of the named dynamic view `id`
   * (US-11): a single step, a whole chain, a `par` block with its contents
   * or a stage-6 block, with the lines it fills.  A `par` block the removal
   * empties goes with it and is reported in `removedParallelBlocks` (its
   * pre-write path); a removal that would leave the block holding only
   * statements LikeC4 discards is rejected on `address`, naming the block
   * (D40).
   *
   * Rejected, with nothing changed: `id` as for {@link LikeC4Mutator.addViewStep}, a view that is not a dynamic view included; an
   * `address` that does not exist or a `text` that does not match
   * (`address`, `text`); a single segment of a chain (`segment`, D31).
   */
  removeViewStep(id: ViewSelector, address: ViewStepAddress): ViewStepWriteResult {
    const view = this.selectDynamicView(id);
    const target = this.statementAddress(view, address, 'address', 'written').statement;
    const result = this.removeFlowContent(view, target);
    return { ...result, removedParallelBlocks: parallelRemovalPaths(result.implicitFlowRemovals ?? []) };
  }

  /** Remove an addressed alternative branch or optional try handler with its body. */
  removeViewFlowPart(id: ViewSelector, address: ViewFlowAddress): ViewFlowRemovalResult {
    const view = this.selectDynamicView(id);
    checkFlowAddress(address);
    const part = stepPartAt(view, address, 'address');
    if (part.keyword === 'try') throw new InvalidWriteError('address', 'the try primary cannot be removed separately');
    return this.removeFlowContent(view, part);
  }

  private removeFlowContent(view: ViewDeclaration, target: ViewStepParent): ViewFlowRemovalResult {
    const plan = planFlowRemoval(view, new Set([target]), this.viewResolver(), 'address');
    const removals = outerFlowRemovals(plan.removed).map((node) => flowRemoval(node, 'address'));
    const file = this.viewFile(view);
    const edits = removalEditsForRanges(this.document(file).fullText, removals);
    this.writeViewEdits(file, edits, new Set(removals.map(({ owner }) => owner)), 'address');
    return { changedFiles: [file], ...(plan.ledger.length > 0 && { implicitFlowRemovals: plan.ledger }) };
  }

  /**
   * Write a new `par` block into the named dynamic view `id` (US-11, D40) at
   * the top-level boundary `opts.path` (a pre-move path; by default after
   * the last top-level statement).  The block holds the existing top-level
   * statements at `opts.statements` (pre-move paths), moved in the order
   * given, then the new steps `opts.steps` (each as `addViewStep` takes and
   * checks it), in the order given.  Rules between moved statements stay
   * where they are.
   *
   * Rejected, with nothing changed: `id` as for {@link LikeC4Mutator.addViewStep}, a view that is not a dynamic view included; no
   * statement and no step, or a block that would contribute no step to
   * LikeC4, which drops such a block (`statements`); a statement path that
   * is not top-level, does not exist, repeats one before it or addresses a
   * `par` block (`statements[i]`); an invalid step (`steps[i].<field>`); a
   * `path` that is not a top-level boundary (`path`).
   */
  addViewParallel(
    id: ViewSelector,
    opts: { path?: number[]; statements?: number[][]; steps?: ViewStepSpec[] } = {},
  ): ViewWriteResult {
    const view = this.selectDynamicView(id);
    checkParallelOptions(opts);
    const { statements = [], steps = [] } = opts;
    if (!Array.isArray(statements)) throw new InvalidWriteError('statements', `expected a list of top-level paths, got ${JSON.stringify(statements)}`);
    if (!Array.isArray(steps)) throw new InvalidWriteError('steps', `expected a list of steps, got ${JSON.stringify(steps)}`);
    if (statements.length + steps.length === 0) {
      throw new InvalidWriteError('statements', 'a par block needs at least one statement or step: LikeC4 drops an empty block');
    }
    const moved: ViewStepStatementEntry[] = [];
    for (const [i, path] of statements.entries()) {
      const field = `statements[${i}]`;
      if (!Array.isArray(path) || path.length !== 1 || !Number.isInteger(path[0]) || path[0]! < 0) {
        throw new InvalidWriteError(field, `${JSON.stringify(path)} is not a top-level path [i]: only top-level statements go into a new par block`);
      }
      const entry = view.steps[path[0]!];
      if (!entry) throw new InvalidWriteError(field, `${JSON.stringify(path)}: ${viewName(view)} has ${view.steps.length} top-level step statement(s)`);
      if (entry.form === 'parallel') {
        throw new InvalidWriteError(field, `${JSON.stringify(path)} is a par block: a par block cannot go into a par block (LikeC4: Nested parallel blocks are not allowed)`);
      }
      if (moved.includes(entry)) throw new InvalidWriteError(field, `${JSON.stringify(path)} is given twice`);
      const issue = stepPlacementIssue(entry);
      if (issue) throw new InvalidWriteError(field, issue);
      moved.push(entry);
    }
    const resolver = this.viewResolver();
    const fields = Array.from(steps, (step, i) => {
      const field = `steps[${i}]`;
      checkStructuredStep(step, field);
      return checkViewStep(view, step, resolver, this.workspace, field);
    });
    if (fields.length === 0 && !moved.some((entry) => contributesSteps(entry, view, resolver))) {
      throw new InvalidWriteError(
        'statements',
        'the new par block would contribute no step: none of its statements gives LikeC4 a step, so LikeC4 would drop the block',
      );
    }
    const insertion = topLevelInsertion(view, opts.path, new Set(moved), 'path');
    const file = this.viewFile(view);
    const doc = this.document(file);
    const transfers = moved.map((entry) => stepTransfer(doc, entry));
    const groupPath = stepBoundaryAfterRemoval(view, insertion, new Set(moved)).path;
    const carried: CarriedStep[] = moved.map((statement, index) => ({
      statement, path: [...groupPath, index], sameParent: false, field: `statements[${index}]`,
    }));
    const eol = lineEndingOf(doc.fullText);
    const render = [
      ...transfers.map((transfer, index) => (indent: string) => (carried[index]!.rendered = transfer.render(indent)).text),
      ...fields.map((step) => stepText(step, eol)),
    ];
    const edits = insertStepEdits(doc, view, insertion, (indent) => generateParallel(indent, render, eol), transfers.map((transfer) => transfer.removal));
    this.writeViewEdits(file, edits, new Set(), 'statements', undefined, () => this.pairTransferredSteps(view, resolver, carried));
    return { changedFiles: [file] };
  }

  /**
   * The statement at a step address of a move or removal: a statement, not a
   * chain segment (D31); path errors are reported on `field`.
   */
  private statementAddress(
    view: ViewDeclaration, address: ViewStepAddress, field: string, scope: StepPathScope = 'legacy',
  ): ReturnType<typeof stepAt> {
    let found: ReturnType<typeof stepAt>;
    try {
      found = stepAt(view, address, '', scope, `${field}.path`);
    } catch (err) {
      if (err instanceof InvalidWriteError && (err.field === 'path' || err.field === 'address')) throw new InvalidWriteError(field, err.detail);
      throw err;
    }
    if (found.segment) {
      throw new InvalidWriteError('segment', `segment ${found.segment.segment} belongs to the chain at ${JSON.stringify(address.path)}: a chain is moved or removed whole`);
    }
    return found;
  }

  /** `checkViewRule` of `rule` in the body of `view`, with the rule writers' fields. */
  private checkRule(view: ViewDeclaration, rule: ViewRuleSpec, inGroup: boolean): void {
    checkRuleSpec(rule, { scope: 'view', view, group: inGroup }, this.viewResolver(), this.workspace, 'rule');
    this.rejectDroppingGlobalPredicates(view, rule, 'rule');
  }

  /**
   * Reject a `global predicate` of `rule` (or of the rules of a group, at
   * any depth) that names a group holding a predicate whose reference
   * LikeC4 1.60.0 cannot compute (`dropsConsumingViews`, FR-002, D208): it
   * then stops computing the view, silently (INV-9).  Such a group can be
   * read, renamed and removed; it is not written by the library.  The
   * catalogue is scanned once per call.
   *
   * @throws {InvalidWriteError} on `<field>.name` (`<field>.rules[i].name` inside a group)
   */
  private rejectDroppingGlobalPredicates(view: ViewDeclaration, rule: ViewRuleSpec, field: string): void {
    let dropping: Map<object, CatalogueEntry> | undefined;
    const visit = (spec: ViewRuleSpec, at: string): void => {
      if (spec.kind === 'group') {
        (spec.rules ?? []).forEach((member, i) => visit(member, `${at}.rules[${i}]`));
        return;
      }
      if (spec.kind !== 'globalPredicate') return;
      const group = this.globals.resolve('globalPredicate', view.type, spec.name);
      if (!group) return;
      dropping ??= this.droppingGlobalPredicateReferences();
      const reference = dropping.get(group.node);
      if (reference) {
        throw new InvalidWriteError(
          `${at}.name`,
          `the ${group.type === 'dynamicPredicateGroup' ? 'dynamic predicate group' : 'predicate group'} '${spec.name}' holds '${reference.text}' (${reference.file}:${reference.line}), which links into the deployment model: LikeC4 would stop computing view '${view.id}'`,
        );
      }
    };
    visit(rule, field);
  }

  /** The first reference LikeC4 cannot compute (`dropsConsumingViews`) of each global predicate group that holds one, by group node. */
  private droppingGlobalPredicateReferences(): Map<object, CatalogueEntry> {
    const byGroup = new Map<object, CatalogueEntry>();
    for (const entry of this.referenceCatalogue().entries()) {
      const target = entry.target;
      if (target === undefined || !('deployment' in target)) continue;
      let group: { $type?: string; $container?: unknown } | undefined = entry.node.$container as typeof group;
      while (group && group.$type !== 'GlobalPredicateGroup' && group.$type !== 'GlobalDynamicPredicateGroup') group = group.$container as typeof group;
      if (!group || byGroup.has(group)) continue;
      const groupType = group.$type === 'GlobalDynamicPredicateGroup' ? 'dynamic' : 'element';
      if (dropsConsumingViews(groupType, target, isInRelationExpression(entry.node, group))) byGroup.set(group, entry);
    }
    return byGroup;
  }

  /** The file the declaration `view` is written in. */
  private viewFile(view: ViewDeclaration): string {
    if (view.file === undefined) throw new Error(`Internal error: ${viewName(view)} has no file`);
    return view.file;
  }

  private pairTransferredSteps(
    before: ViewDeclaration,
    oldResolver: ViewReferenceResolver,
    carried: readonly CarriedStep[],
  ): PairingOptions {
    const view = this.selectDynamicView(before.id!);
    const resolver = this.viewResolver();
    const oldPresence = oldResolver.stepContribution(before);
    const ranges = carried.map(({ statement, path, rendered, sameParent, field, branch }) => {
      const candidate = branch ? stepPartAt(view, { path }, field) : stepAt(view, { path }, field, 'written').statement;
      validateStepTransfer(statement, candidate, oldPresence, view, resolver, this.workspace, sameParent, field);
      const original = 'form' in statement ? statement.node.$cstNode : statement.span;
      const candidateStart = 'form' in statement ? candidate.node.$cstNode?.offset
        : 'form' in candidate ? undefined : candidate.span?.offset;
      const start = original && rendered?.offsetOf(original.offset);
      if (!original || start === undefined || candidateStart === undefined) throw new InvalidWriteError(field, 'the transferred statement could not be identified');
      return { original, start: candidateStart - start, rendered: rendered! };
    });
    return { carriedOffset(record) {
      const { offset, file } = record;
      if (file !== before.file || offset === undefined) return undefined;
      const range = ranges.find(({ original }) => original.offset <= offset && offset < original.end);
      if (!range) return undefined;
      const relative = range.rendered.offsetOf(offset);
      if (relative === undefined) throw new Error('internal: a carried reference has no source anchor');
      return range.start + relative;
    } };
  }

  /**
   * Apply the edits of a view write to `file`, guarded by the reference
   * snapshot with view references (INV-8): `removed` holds the AST nodes the
   * write deletes on purpose; a reference that would link elsewhere
   * afterwards rejects the write on `field`, with nothing changed, as does an
   * edit the file's parser refuses.
   */
  private writeViewEdits(
    file: string, edits: TextEdit[], removed: ReadonlySet<object>, field: string,
    pairing?: PairingOptions, validateCandidate?: () => PairingOptions, syntaxField = field,
  ): void {
    const doc = this.document(file);
    const before = this.referenceSnapshot(removed);
    const snapshot = this.snapshot();
    try {
      refusedOn(syntaxField, () => this.applyEditsToFile(file, edits, field));
      const copies = this.boundProject ? copiedFileRanges(doc.fullText, edits) : undefined;
      const options = validateCandidate?.() ?? pairing;
      this.rejectChangedReferences(
        before,
        new Map([[file, insertedRanges(doc.fullText, edits)]]),
        file,
        { field, action: `writing into '${file}'` },
        this.boundProject ? {
          ...options,
          sameBinding: (old, current) => sameReferenceLocation(old.entry.importBinding, current.entry.importBinding,
            carryLocations(new Map([[file, copies!]]))),
        } : options,
      );
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
  }

  // ---------------------------------------------------------------------------
  // Deployment model writes
  // ---------------------------------------------------------------------------

  /**
   * Add a deployment node as a child of node `parentId`, or as a root node
   * when `parentId` is null. Omit `opts.declarationForm` or pass `name-first`
   * to write `name = kind`. Pass `kind-first` to write `kind name`.
   * Plain titles are inline. Markdown titles, summary, description,
   * technology, tags, links, style and metadata are written in the body.
   *
   * A child node is written at the end of the body of its parent's
   * declaration (a body `{ ... }` is created when the declaration has none),
   * also when the parent has children in `extend` blocks.  A root node is
   * written into a `deployment` block chosen by `opts.file` and LikeC4's
   * document order (see {@link chooseDeploymentPlacement}); a new block is
   * created when there is none.
   *
   * The write is rejected, with no file changed, when:
   *  - `name` is not one identifier or is reserved, or a node or instance of
   *    any loaded file already has the new id (children declared in `extend`
   *    blocks included) — field `name`;
   *  - `kind` is not declared as a deployment node kind — `kind`;
   *  - the declaration form is invalid — `declarationForm`;
   *  - a tag is not declared, or a style value is invalid — `tags[i]`,
   *    `style.<field>`;
   *  - a link is faulty — `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string);
   *  - `parentId` is not declared, is an instance, or is declared more than
   *    once — `parent`;
   *  - `file` is given for a child node, or is not a loaded file — `file`;
   *  - the new node would change what an existing reference links to (a
   *    deployment relationship endpoint, a deployment view rule, ...), or a
   *    protected place (an import or text the parser could not recover) names its
   *    name as a bare identifier or the leading segment of a dotted name
   *    (FR-004, D107) — `name`.
   *
   * @param parentId - Deployment id of the parent node, or null for a root node
   * @param opts     - Name, kind and properties of the new node
   * @returns The id of the new node.
   * `block` (CLI `--block`, batch `block`) selects a top-level deployment block
   * and its scope. Conflicting selectors fail on `block`. Syntax errors use a
   * supplied `file`, otherwise `block`. Address errors name the offending field.
   */
  addDeploymentNode(parentId: string | null, opts: AddDeploymentNodeOpts): string {
    checkElementName(opts.name);
    if (opts.extend !== undefined) checkDeploymentExtendPlacement(opts.extend, parentId, opts.file, 'parent');
    checkKind(opts.kind, 'deploymentNode', this.workspace);
    checkTags(opts.tags, this.workspace);
    checkLinks(opts.links);
    checkStyle(opts.style, 'element', this.workspace);
    checkMetadata(opts.metadata);
    const addressed = opts.block === undefined ? undefined : checkPlacementAddress('deployment', opts.block,
      { file: opts.file, nested: parentId !== null || opts.extend !== undefined }, this.documents, this.editableScope());
    if (parentId !== null && opts.file !== undefined) {
      throw new InvalidWriteError(
        'file',
        `a child node is written in the declaration of its parent '${parentId}'; file is accepted for a root node only`,
      );
    }
    const selected = opts.extend === undefined ? undefined : this.deploymentExtendPlacement(parentId!, opts.extend, 'parent', 'extend');
    const parent = parentId === null || selected ? undefined : nodeDeclaration(this.deployments, parentId, 'parent');
    const id = parentId === null ? opts.name : `${parentId}.${opts.name}`;
    if (this.deployments.has(id)) {
      // LikeC4 reports a duplicate for two nodes or instances of one id
      // anywhere in the project.
      throw new InvalidWriteError('name', `a node or instance '${id}' is already declared (in a loaded file)`);
    }
    this.rejectCapturedName(opts.name, 'element', 'name', `a deployment node named '${opts.name}'`);

    const { file: _file, extend: _extend, ...props } = opts;
    const snippet = (file: string) => (indent: string): string =>
      generateDeploymentNode({ indent, ...props }, lineEndingOf(this.document(file).fullText));
    if (selected) {
      const { address: { file }, inserts } = selected;
      inserts.append(snippet(file)(inserts.innerIndent) + '\n');
      this.applyAuthoredExtendEdits(new Map([[file, inserts.apply([])]]), 'name', (_snapshot, _catalogue, documents) => {
        this.stagedDeploymentChild(documents, selected, id, 'node');
      });
      return id;
    }
    let filename: string;
    let edit: TextEdit;
    if (parent) {
      if (parent.file === undefined) throw new Error(`Internal error: declaration of '${parentId}' has no file name`);
      filename = parent.file;
      this.requireEditable(filename, 'parent');
      edit = declarationBodyInsertEdit(this.document(filename), parent.node, snippet(filename));
    } else {
      const placement = addressed ? addressedPlacement('deployment', addressed) : chooseDeploymentPlacement(this.editableDocuments(), opts.file);
      filename = placement.file;
      if (addressed) this.checkDestinationSyntax(filename, opts.file !== undefined);
      edit = deploymentInsertEdit(this.document(filename), placement, snippet(filename));
    }

    const doc = this.document(filename);
    const before = this.referenceSnapshot();
    const snapshot = this.snapshot();
    try {
      const write = () => this.applyEdit(filename, edit, 'name');
      if (addressed) refusedOn(destinationField(true, opts.file !== undefined, 'name'), write);
      else write();
      this.rejectChangedReferences(before, new Map([[filename, insertedRanges(doc.fullText, [edit])]]), id);
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
    return id;
  }

  /**
   * Update the properties of deployment node `id` (see
   * {@link getDeploymentNode} for how ids are written).  The node must be
   * declared exactly once; a node declared in an `extend` block is
   * addressed by its id like any other.
   *
   * Semantics apply to the node's effective values, as for
   * {@link updateElement}:
   *  - `kind`: REASSIGN to a uniquely declared deployment node kind. The
   *    declaration keeps its identity and inherits defaults from the new kind.
   *  - `title`, `summary`, `description`, `technology`: REPLACE every
   *    declaration LikeC4 reads, inline and in the body.  A new title is
   *    written inline; summary, description and technology go into the body
   *    (a node has no inline technology).
   *  - `tags`, `links`: REPLACE.  An empty array clears them.
   *  - `style`: MERGE per field.  `style.icon` is written into the body-level
   *    `icon` property when the body has one (it overrides the style block's
   *    icon), else into the style block.
   *  - `metadata`: MERGE with `null` deleting a key.
   *
   * When the patch sets `tags` or `links`, those are removed from every
   * `extend <node>` block whose path is exactly `id`, in every loaded file;
   * every metadata key of the patch is removed from those blocks too.
   * Blocks of other nodes (descendants included) are not touched. A kind
   * request also requires a provable path for the declaration's enclosing
   * extension, including when the requested kind is already written.
   *
   * A `tags`, `links` or `metadata` update is rejected while any loaded file
   * has syntax errors ({@link validate}): an `extend` block could hide in it.
   * The operation is atomic in memory.
   *
   * @param id    - Deployment id of the node
   * @param patch - Properties to change (undefined = keep existing)
   * @returns The files that changed.
   * @throws {InvalidWriteError} on `id` when no node has the id, it is an
   *   instance, is read-only, is declared more than once, or a kind request
   *   cannot prove its authored source; on `kind` when the requested kind is
   *   invalid or ambiguous, or the result cannot retain affected bindings;
   *   on `tags[i]` / `style.<field>`
   *   for an invalid value; on `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string) for a faulty
   *   link; on `tags`, `links` or `metadata` while a file has syntax errors
   */
  updateDeploymentNode(id: string, patch: UpdateDeploymentNodePatch): UpdateDeploymentNodeResult {
    const { kind, declarationForm } = patch;
    if (Object.hasOwn(patch, 'textPlacement')) {
      throw new InvalidWriteError('textPlacement', 'deployment node updates do not accept logical text placement');
    }
    checkDeclarationUpdateForm(declarationForm);
    const unsetField = declarationUnsetField(patch);
    if (kind !== undefined || declarationForm !== undefined || unsetField) {
      checkDeclarationPatchFields(patch, 'deployment node', ['kind', 'declarationForm']);
      checkDeclarationTextInputs(patch);
    }
    checkTags(patch.tags, this.workspace);
    checkLinks(patch.links);
    checkDeclarationStylePatch(patch.style, 'element', this.workspace);
    checkMetadata(patch.metadata, true);
    const declaration = nodeDeclaration(this.deployments, id, 'id');
    const { file } = declaration;
    if (file === undefined) throw new Error(`Internal error: declaration of '${id}' has no file name`);
    this.requireEditable(file, 'id');
    const node = declaration.node as Parameters<typeof deploymentNodeInlineAnchor>[0];
    const document = this.document(file);
    const name = kind === undefined ? undefined : this.proveDeploymentKindSource(declaration, file, node, document);
    if (kind !== undefined) this.checkDeploymentKindAssignment(kind);
    const kindEdit = kind === undefined ? undefined : elementKindEdit(node, kind);

    const clearing = {
      tags: patch.tags !== undefined,
      links: patch.links !== undefined,
      metadataKeys: patch.metadata ? Object.keys(patch.metadata) : [],
    };
    const crossField = clearing.tags ? 'tags' : clearing.links ? 'links' : clearing.metadataKeys.length > 0 ? 'metadata' : undefined;
    if (crossField !== undefined) this.rejectFieldWhileSyntaxErrors(crossField, `'${id}'`);

    const editsByFile = new Map<string, TextEdit[]>();
    const header = declarationHeaderEdit(node, document.fullText, declarationForm, kindEdit);
    addEditGroup(
      editsByFile,
      file,
      updateDeclarationEdits(node, document, patch, deploymentNodeInlineAnchor(node), {
        styleIconInBodyIcon: true,
      }),
    );
    if (header) addEditGroup(editsByFile, file, [header]);
    if (crossField !== undefined) {
      for (const block of this.deployments.extendBlocks(id)) {
        if (block.file === undefined) throw new Error(`Internal error: extend block of '${id}' has no file name`);
        const extend = block.node as Parameters<typeof clearExtendContributionsEdits>[1];
        addEditGroup(editsByFile, block.file, clearExtendContributionsEdits(this.document(block.file), extend, clearing));
      }
    }
    if (kind === undefined && declarationForm === undefined && !unsetField) return { changedFiles: this.applyEditGroups(editsByFile) };
    const verify: VerifyReferenceGeneration | undefined = name && ((_snapshot, _catalogue, documents) => {
      const edited = documents.get(file)!;
      const [candidate, ...others] = new DeploymentIndex([{ file, ast: edited.ast }]).declarations(id);
      const editedNode = candidate?.node as typeof node | undefined;
      const editedName = GrammarUtils.findNodeForProperty(editedNode?.$cstNode as CstNode | undefined, 'name');
      const carriedName = carryReferenceRange(name, copiedFileRanges(document.fullText, editsByFile.get(file) ?? []));
      if (others.length > 0 || candidate?.type !== 'node' || editedNode?.kind?.$refText !== kind ||
          !editedName || !carriedName || editedName.offset !== carriedName.offset || editedName.end !== carriedName.end) {
        throw new InvalidWriteError('kind', 'the edited declaration cannot be proved to retain its identity with the requested kind');
      }
    });
    return { changedFiles: this.applyAuthoredDeclarationUpdate(editsByFile, {
      receiver: 'deployment', id, file, range: node.$cstNode,
      enclosingExtend: kind === undefined ? undefined : declaration.frames.find(frame => frame.type === 'extend')?.node.$cstNode,
      field: kind !== undefined ? 'kind' : header ? 'declarationForm' : unsetField ?? 'declarationForm',
      replaced: kindEdit && [{ file, range: kindEdit }],
    }, verify) };
  }

  /** Rename one authored deployment node and preserve references to it and its subtree. */
  renameDeploymentNode(id: string, newName: string): DeploymentIdentityResult {
    checkReferenceForm(id, 'id');
    const declaration = nodeDeclaration(this.deployments, id, 'id');
    const file = declaration.file!;
    this.requireEditable(file, 'id');
    const node = declaration.node as Parameters<typeof deploymentNodeInlineAnchor>[0];
    const name = this.proveDeploymentKindSource(declaration, file, node, this.document(file));
    checkElementName(newName, 'newName');
    if (newName === declaration.name) return { id, changedFiles: [] };
    const next = declaration.parentId === undefined ? newName : `${declaration.parentId}.${newName}`;
    return { id: next, changedFiles: this.rewriteDeploymentIdentity(declaration, next, {
      edits: new Map([[file, [{ offset: name.offset, end: name.end, newText: newName }]]]),
      rename: { range: name, name: newName },
    }, 'newName') };
  }

  /** Rename a deployed instance in its current authored body, retaining its logical target. */
  renameDeploymentInstance(id: string, newName: string): DeploymentIdentityResult {
    const { declaration, file, name, implicit } = this.deploymentInstanceIdentitySource(id);
    checkElementName(newName, 'newName');
    if (newName === declaration.name) return { id, changedFiles: [] };
    const next = `${declaration.parentId}.${newName}`;
    const at = declaration.node.$cstNode!.offset;
    const edit = implicit ? { offset: at, end: at, newText: `${newName} = ` }
      : { offset: name.offset, end: name.end, newText: newName };
    return { id: next, changedFiles: this.rewriteDeploymentIdentity(declaration, next, {
      edits: new Map([[file, [edit]]]), rename: { range: name, name: newName, implicit },
    }, 'newName') };
  }

  private deploymentInstanceIdentitySource(id: string) {
    checkReferenceForm(id, 'id');
    const declaration = instanceDeclaration(this.deployments, id, 'id');
    const file = declaration.file!;
    this.requireEditable(file, 'id');
    const node = declaration.node;
    const name = deploymentDeclarationSite(declaration)?.range;
    const range = node.$cstNode;
    const source = this.document(file);
    if (!range || !name || source.fullText.slice(name.offset, name.end) !== declaration.name ||
        source.errors.some(({ offset, length }) => offset + length > range.offset && offset <= range.end) ||
        checkBraceBalance(source.fullText.slice(range.offset, range.end)) !== null ||
        !new DeploymentResolver(this.deployments, this.workspace).instanceElement(node)) {
      throw new InvalidWriteError('id', `'${id}' has no safely editable instance declaration with a proven logical target`,
        range && [this.deploymentWriteSite(file, range, 'deployment-path')]);
    }
    this.proveDeploymentDeclarationReceiver(declaration, 'id');
    return { declaration, file, name, implicit: node.name === undefined };
  }

  /** Move a deployment node to the requested authored body or root block. */
  moveDeploymentNode(id: string, target: MoveDeploymentNodeTarget): DeploymentIdentityResult {
    checkDeploymentMoveTarget(target, true);
    checkReferenceForm(id, 'id');
    const declaration = nodeDeclaration(this.deployments, id, 'id');
    this.requireEditable(declaration.file!, 'id');
    this.proveDeploymentKindSource(declaration, declaration.file!,
      declaration.node as Parameters<typeof deploymentNodeInlineAnchor>[0], this.document(declaration.file!));
    return this.moveDeploymentDeclaration(declaration, target);
  }

  /** Move a deployed instance under an authored node body, retaining its name and logical provider. */
  moveDeploymentInstance(id: string, target: MoveDeploymentInstanceTarget): DeploymentIdentityResult {
    checkDeploymentMoveTarget(target, false);
    const { declaration } = this.deploymentInstanceIdentitySource(id);
    return this.moveDeploymentDeclaration(declaration, target);
  }

  private moveDeploymentDeclaration(declaration: DeploymentDeclaration, target: MoveDeploymentNodeTarget): DeploymentIdentityResult {
    const from = declaration.file!;
    const { parent, extend } = target;
    const addressed = target.block === undefined ? undefined : checkPlacementAddress('deployment', target.block,
      { file: target.file, nested: parent !== null || extend !== undefined }, this.documents, this.editableScope());
    const field = parent === null && target.file !== undefined ? 'file' : 'parent';
    if (parent !== null && isSameOrDescendant(parent, declaration.id)) {
      throw new InvalidWriteError('parent', 'the destination is the moved declaration or one of its descendants');
    }
    const owner = parent === null ? undefined : nodeDeclaration(this.deployments, parent, 'parent');
    if (owner) this.proveDeploymentKindSource(owner, owner.file!,
      owner.node as Parameters<typeof deploymentNodeInlineAnchor>[0], this.document(owner.file!), 'parent');
    const selected = extend && this.deploymentExtendPlacement(parent!, extend, 'parent', 'extend');
    if (selected) {
      const chain = new DeploymentResolver(this.deployments, this.workspace).proveExtensionReceiver(parent!);
      if (!chain) throw new InvalidWriteError('parent', `cannot prove the destination extension receiver '${parent}'`);
      for (const ancestor of chain) this.proveDeploymentDeclarationReceiver(ancestor, 'parent');
      this.proveDeploymentExtensionHeader(selected.address.file, selected.block, 'extend.file');
    }
    if (target.file !== undefined) checkFile(target.file, this.editableFiles ?? this.documents.keys());
    const destination = addressed?.file ?? selected?.address.file ?? owner?.file ?? target.file ?? from;
    const ownerField = selected ? 'extend.file' : field;
    this.requireEditable(destination, ownerField);
    const doc = this.document(destination);
    const syntaxField = destinationField(!!addressed, target.file !== undefined, ownerField);
    const root = addressed?.node ?? (parent === null ? chooseDeploymentPlacement(this.editableDocuments(), destination).block : undefined);
    const body = selected?.block.node.body ?? owner?.node.body ?? root;
    const container = (declaration.node as { $container?: object }).$container;
    if (destination === from && body && container === body) return { id: declaration.id, changedFiles: [] };

    if (destination !== from) {
      const [relative] = relativeValues(declaration.node);
      if (relative) throw new InvalidWriteError(syntaxField, `moving the declaration would change its relative ${relative.kind} '${relative.value}'`,
        [this.deploymentWriteSite(from, { offset: relative.offset, end: relative.offset + relative.value.length }, 'deployment-path')]);
    }
    const id = parent === null ? declaration.name : `${parent}.${declaration.name}`;
    const range = declaration.node.$cstNode!;
    const source = this.document(from).fullText;
    const text = declarationText(source, range.offset, range.end, true);
    const cut = buildRemovalEdit(source, text.offset, text.end);
    const cutEdit = { offset: cut.offset, end: cut.end, newText: cut.newText };
    const lineEnding = lineEndingOf(doc.fullText);
    let inserts = selected && BodyInsertions.forBody(selected.block.node as Parameters<typeof BodyInsertions.forBody>[0],
      doc.fullText, getNodeIndent(selected.block.node, doc.fullText), lineEnding);
    if (!inserts && owner) {
      const node = owner.node as Parameters<typeof BodyInsertions.forDeclaration>[0];
      inserts = BodyInsertions.forDeclaration(node, doc.fullText, getNodeIndent(node, doc.fullText), undefined, lineEnding);
    }
    if (addressed) this.checkDestinationSyntax(destination, target.file !== undefined);
    if (root?.$cstNode) inserts = BodyInsertions.forBlock(root.$cstNode, doc.fullText, getNodeIndent(root, doc.fullText), lineEnding);
    const moved = renderMovedDeclaration(text, inserts?.innerIndent ?? '  ', lineEnding, source);
    const edits = new Map<string, TextEdit[]>();
    let insertions: TextEdit[];
    if (inserts) {
      inserts.append(moved.text + lineEnding);
      insertions = inserts.apply(destination === from ? [cutEdit] : []);
    } else {
      insertions = [blockInsertEdit('deployment', doc, {}, () => moved.text, { preserveSnippetLineEndings: true })];
      if (destination === from) insertions.push(cutEdit);
    }
    edits.set(destination, insertions);
    if (destination !== from) edits.set(from, [cutEdit]);
    const changedFiles = this.rewriteDeploymentIdentity(declaration, id, { edits, move: { range, destination, carry: moved.carry } }, ownerField, syntaxField);
    return { id, changedFiles };
  }

  private proveDeploymentKindSource(
    declaration: DeploymentDeclaration,
    file: string,
    node: Parameters<typeof deploymentNodeInlineAnchor>[0],
    document: ParsedDocument,
    field = 'id',
  ): CstNode {
    const range = node.$cstNode as CstNode | undefined;
    const name = GrammarUtils.findNodeForProperty(range, 'name');
    const token = node.kind?.$refNode;
    if (!range || !name || name.text !== declaration.name || !token ||
        document.fullText.slice(token.offset, token.end) !== node.kind?.$refText ||
        document.errors.some(({ offset, length }) => offset + length > range.offset && offset <= range.end) ||
        checkBraceBalance(document.fullText.slice(range.offset, range.end)) !== null) {
      throw new InvalidWriteError(field, `'${declaration.id}' has no safely editable deployment declaration`,
        range && [this.deploymentWriteSite(file, range, 'deployment-path')]);
    }
    this.proveDeploymentDeclarationReceiver(declaration, field);
    return name;
  }

  private proveDeploymentDeclarationReceiver(declaration: DeploymentDeclaration, field: string): void {
    const receiver = declaration.frames.find(frame => frame.type === 'extend');
    if (!receiver) return;
    const path = new DeploymentResolver(this.deployments, this.workspace).proveExtensionReceiver(receiver.target);
    if (!path) {
      const range = receiver.node.$cstNode;
      throw new InvalidWriteError(field, `cannot prove the enclosing deployment receiver '${receiver.target}' of '${declaration.id}'`,
        range && [this.deploymentWriteSite(declaration.file!, range, 'extend-block')]);
    }
    for (const owner of [declaration, ...path]) {
      const enclosing = owner.frames.find(frame => frame.type === 'extend');
      if (enclosing) this.proveDeploymentExtensionHeader(owner.file!, enclosing, field);
    }
  }

  private proveDeploymentExtensionHeader(file: string, { node, target }: Pick<DeploymentExtendRef, 'node' | 'target'>, field = 'id'): void {
    const doc = this.document(file);
    const block = node.$cstNode;
    const opening = (node.body?.['$cstNode'] as TextRange | undefined)?.offset;
    if (block && opening !== undefined && block.offset < opening &&
        doc.fullText.startsWith('extend', block.offset) && doc.fullText[opening] === '{') {
      // Lexer recovery can leave the receiver path intact even when the gap before the brace is damaged.
      const error = doc.errors.find(({ offset, length }) => offset <= opening && offset + Math.max(1, length) > block.offset);
      if (!error) return;
      const range = { offset: error.offset, end: error.offset + error.length };
      throw new InvalidWriteError(field, `the enclosing deployment receiver '${target}' has a recovered header`,
        [this.deploymentWriteSite(file, range, 'syntax-diagnostic')]);
    }
    throw new InvalidWriteError(field, `the enclosing deployment receiver '${target}' has no identifiable header`,
      block && [this.deploymentWriteSite(file, block, 'extend-block')]);
  }

  private checkDeploymentKindAssignment(kind: string): void {
    checkKind(kind, 'deploymentNode', this.workspace);
    if (!isSpecificationName('deploymentNode', kind)) {
      throw new InvalidWriteError('kind', `${JSON.stringify(kind)} is not accepted by LikeC4 as the name of a deployment node kind`);
    }
    const declarations = this.specificationDeclarations('deploymentNode', kind);
    if (declarations.length === 1) return;
    const sites = declarations.flatMap(({ file, node }) => {
      const range = node.kind?.$cstNode ?? node.$cstNode;
      return range ? [this.deploymentWriteSite(file, range, 'kind-declaration')] : [];
    });
    throw new InvalidWriteError('kind', `'${kind}' must identify one declared deployment node kind in the selected scope`, sites);
  }

  private deploymentWriteSite(file: string, cst: TextRange, construct: RelatedConstruct['construct']): RelatedConstruct {
    const { line, column } = this.position(file, cst.offset);
    return { project: this.boundProject?.id ?? 'default', file, line, column,
      range: { offset: cst.offset, end: cst.end, line: line - 1, column: column - 1 }, construct };
  }

  private rewriteDeploymentIdentity(
    declaration: DeploymentDeclaration, newId: string, change: DeploymentIdentityChange, field: string, syntaxField = field,
  ): string[] {
    const oldId = declaration.id;
    const file = declaration.file!;
    const project = this.boundProject?.id ?? 'default';
    const ids = new Map(this.deployments.ids().filter(id => id === oldId || (declaration.type === 'node' && isSameOrDescendant(id, oldId)))
      .map(id => [id, newId + id.slice(oldId.length)]));
    const sigma = new Substitution(new Map(), ids);
    this.rejectAffectedNames(new Set([...ids.keys()].map(id => id.slice(id.lastIndexOf('.') + 1))), field, `editing '${oldId}'`);
    if (change.rename) this.rejectCapturedName(change.rename.name, 'element', field, `the new name '${change.rename.name}'`);
    for (const [old, next] of ids) {
      if (this.deployments.declarations(old).length !== 1 || (this.deployments.has(next) && !ids.has(next))) {
        throw new InvalidWriteError(field, `cannot map deployment declaration '${old}' uniquely to '${next}'`);
      }
    }

    const before = this.referenceCatalogue();
    const records = before.entries();
    const parsed = new Map(this.documents);
    const composed = new Map<string, TextEdit[]>();
    const sites = new Map<CatalogueEntry, ReferenceLocation>(records.map(entry => [entry, { file: entry.file, range: entry.range }]));
    const move = change.move;
    const carried = (site: ReferenceLocation): boolean => move !== undefined && site.file === file &&
      within(move.range, site.range.offset, site.range.end);
    const movedSites = new Set(move ? records.filter(carried) : []);
    const changedSites = new Set(movedSites);
    const nameSites = new Map<number, { original: TextRange; current: ReferenceLocation }>();
    const relationSites = new Map<DeploymentRelationRef, ReferenceLocation>();
    if (change.rename) nameSites.set(change.rename.range.offset, { original: change.rename.range, current: { file, range: change.rename.range } });
    if (move) {
      for (const id of ids.keys()) {
        const site = deploymentDeclarationSite(this.deployments.declarations(id)[0]!);
        if (site && carried(site)) nameSites.set(site.range.offset, { original: site.range, current: site });
      }
      for (const relation of this.deployments.relations()) {
        if (relation.file !== undefined && relation.node.$cstNode) {
          relationSites.set(relation, { file: relation.file, range: relation.node.$cstNode });
        }
      }
    }
    const stage = (groups: Map<string, TextEdit[]>, cutting = false, rewrittenTargets?: ReadonlySet<CatalogueEntry>) => {
      for (const [path, edits] of groups) {
        this.requireEditable(path, field);
        const source = parsed.get(path)!.fullText;
        const written = withLineEnding(edits, lineEndingOf(source));
        const copies = sourceCopies(source, 0, source.length, written);
        const follow = (site: ReferenceLocation, followExplicitEdit = false): ReferenceLocation | undefined => {
          if (site.file !== path || (cutting && carried(site))) return site;
          const range = carryRewrittenReference(site.range, written, followExplicitEdit ? [] : copies);
          return range && { file: path, range };
        };
        for (const [entry, site] of sites) {
          const next = follow(site, rewrittenTargets?.has(entry));
          if (!next) throw projectReferenceError(project, field, entry, 'has no identifiable authored site after this edit');
          sites.set(entry, next);
        }
        for (const pair of nameSites.values()) {
          const next = follow(pair.current);
          if (!next) throw new InvalidWriteError(field, 'cannot identify a transported declaration name');
          pair.current = next;
        }
        for (const [relation, site] of relationSites) {
          const next = follow(site);
          if (!next) throw new InvalidWriteError(field, 'cannot identify a surviving deployment relationship');
          relationSites.set(relation, next);
        }
        parsed.set(path, this.parseEdited(path, applyEdits(source, written)));
        composed.set(path, composeEdits(composed.get(path) ?? [], written));
      }
      const workspace = new WorkspaceIndex([...parsed].map(([path, doc]) => ({ file: path, ast: doc.ast })));
      this.buildProjectIndexes(parsed, workspace);
      return planGeneration(parsed, workspace, this.boundProject?.id);
    };

    const addRewrite = (groups: Map<string, TextEdit[]>, original: CatalogueEntry, entry: CatalogueEntry, edits: TextEdit[]): void => {
      if (edits.length === 0) return;
      if (this.editableFiles && !this.editableFiles.has(entry.file)) {
        throw projectReferenceError(project, field, entry, 'needs a rewrite outside the editable sources');
      }
      const source = parsed.get(entry.file)!.fullText;
      addEditGroup(groups, entry.file, edits.map(edit => withReferenceComments(source, edit)));
      changedSites.add(original);
    };
    const strict = records.filter(entry => entry.role === 'extend-node-target');
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    return refusedOn(syntaxField, () => {
      let current = stage(change.edits, move !== undefined);
      if (change.rename?.implicit) {
        const [written] = current.deployments.declarations(newId);
        const site = written && deploymentDeclarationSite(written);
        const target = written && deploymentInstanceTargetSite(written);
        const pair = nameSites.get(change.rename.range.offset)!;
        if (!site || !target || !sameReferenceLocation(pair.current, target, old => old)) {
          throw new InvalidWriteError(field, 'cannot identify the renamed instance at its original logical target');
        }
        pair.current = site;
      }
      if (move) {
        const candidate = current.deployments.declarations(newId)[0];
        const root = move.carry({ offset: move.range.offset, end: move.range.offset + 1 });
        if (!root || !candidate?.node.$cstNode || candidate.file !== move.destination) {
          throw new InvalidWriteError(field, 'cannot locate the moved declaration in the destination');
        }
        const shift = candidate.node.$cstNode.offset - root.offset;
        const relocate = (site: ReferenceLocation): ReferenceLocation => {
          const range = move.carry(site.range);
          if (!range) throw new InvalidWriteError(field, 'cannot carry an authored site into the destination');
          return { file: move.destination, range: { offset: range.offset + shift, end: range.end + shift } };
        };
        for (const entry of movedSites) sites.set(entry, relocate(entry));
        for (const pair of nameSites.values()) pair.current = relocate(pair.current);
        for (const [relation, site] of relationSites) {
          if (relation.file === file && relation.node.$cstNode && within(move.range, relation.node.$cstNode.offset, relation.node.$cstNode.end)) {
            relationSites.set(relation, relocate(site));
          }
        }
      }
      const at = (entry: CatalogueEntry, catalogue: ReferenceCatalogue): CatalogueEntry => {
        const site = sites.get(entry)!;
        const now = catalogue.uniqueWithin(site.file, entry.role, site.range);
        if (!now) throw projectReferenceError(project, field, entry, 'has no identifiable authored site after this edit');
        sites.set(entry, now);
        return now;
      };
      // Transport surviving sites through the destination layout before replacing strict paths.
      const strictRewrites = new Map<string, TextEdit[]>();
      for (const entry of strict) {
        const path = referencePath(entry);
        const next = ids.get(path);
        if (next === undefined) continue;
        if (!resolver.proveExtensionReceiver(path)) throw projectReferenceError(project, field, entry, 'has an unproved strict receiver');
        if (next === path) continue;
        const now = at(entry, current.catalogue);
        const segments = writtenSegments(now.node);
        const parts = next.split('.');
        addRewrite(strictRewrites, entry, now, segments.length === parts.length
          ? segments.flatMap((segment, i) => segment.name === parts[i] ? [] : [{
            offset: segment.offset, end: segment.end, newText: parts[i]!,
          }])
          : [{ offset: now.offset, end: now.end, newText: next }]);
      }
      if (strictRewrites.size > 0) current = stage(strictRewrites);
      const reconnected = new Map<string, TextEdit[]>();
      const rewrittenTargets = new Set<CatalogueEntry>();
      for (const entry of movedSites) {
        if (entry.role !== 'instance-of') continue;
        const now = at(entry, current.catalogue);
        if (!entry.target || !('model' in entry.target)) {
          throw projectReferenceError(project, field, entry, 'has no provable logical provider');
        }
        if (targetKey(entry.target) === targetKey(now.target)) continue;
        const container = now.node.$container?.$container as DeploymentAstNode | undefined;
        const resolver = new DeploymentResolver(current.deployments, current.workspace);
        const rebound = container && resolver.resolveElementInput(entry.target.model, container);
        if (!rebound || rebound.fqn !== entry.target.model) {
          const lostImport = entry.importBinding !== undefined && entry.file !== now.file &&
            current.catalogue.physicalTarget(now).kind === 'none';
          throw projectReferenceError(project, lostImport ? syntaxField : field, entry, 'cannot reach its original logical provider in the destination');
        }
        const candidate = [...ids.values()].flatMap(id => current.deployments.declarations(id)).find(d => d.node === container);
        if (!candidate) throw projectReferenceError(project, field, entry, 'has no identifiable moved instance');
        addRewrite(reconnected, entry, now, instanceTargetEdits(candidate, rebound.spelling, true));
        rewrittenTargets.add(entry);
      }
      if (reconnected.size > 0) current = stage(reconnected, false, rewrittenTargets);
      const nextResolver = new DeploymentResolver(current.deployments, current.workspace);
      for (const entry of strict) {
        const wasBound = resolver.proveExtensionReceiver(referencePath(entry));
        const now = at(entry, current.catalogue);
        const isBound = nextResolver.proveExtensionReceiver(referencePath(now));
        if (!wasBound && isBound) throw projectReferenceError(project, field, entry, 'would gain a strict receiver');
        if (wasBound && (!isBound || referencePath(now) !== sigma.deployment(wasBound.at(-1)!.id))) {
          throw projectReferenceError(project, field, entry, 'would lose its strict receiver');
        }
      }

      const rewrites = new Map<string, TextEdit[]>();
      for (const entry of records) {
        if (!entry.target || entry.role === 'extend-node-target') continue;
        const now = at(entry, current.catalogue);
        if (targetKey(sigma.target(entry.target)) === targetKey(now.target)) continue;
        if (entry.unmodelled) throw projectReferenceError(project, field, entry, 'cannot be rewritten at this authored site');
        const form = writtenForm(entry, before, now, current.catalogue, sigma,
          target => fullText(target, sigma, id => before.instanceElement(id)));
        if (!form) throw projectReferenceError(project, field, entry, 'cannot be rewritten to keep its original binding');
        addRewrite(rewrites, entry, now, form.edits);
      }
      const final = rewrites.size > 0 ? stage(rewrites) : current;
      for (const entry of records) at(entry, final.catalogue);
      const copies = new Map([...composed].map(([path, edits]) => [path, copiedFileRanges(this.document(path).fullText, edits)]));
      const carry = carryLocations(copies, true);
      const names: MovedDeclarations = { from: file, names: nameSites };
      const carryName = carryMovedDeclarations(carry, names);
      const finalResolver = new DeploymentResolver(final.deployments, final.workspace);
      for (const [old, next] of ids) {
        const source = this.deployments.declarations(old)[0]!;
        const [candidate, ...others] = final.deployments.declarations(next);
        const original = deploymentDeclarationSite(source);
        if (!original || !candidate || others.length > 0 || candidate.type !== source.type ||
            !sameReferenceLocation(original, deploymentDeclarationSite(candidate), carryName)) {
          throw new InvalidWriteError(field, `cannot preserve the authored deployment declaration '${old}' at '${next}'`);
        }
        if (deploymentDeclarationReported(source, this.deployments, this.workspace, resolver) &&
            !deploymentDeclarationReported(candidate, final.deployments, final.workspace, finalResolver)) {
          throw new InvalidWriteError(field, `the deployment declaration '${old}' would disappear from the model`,
            [this.deploymentWriteSite(original.file, original.range, 'deployment-path')]);
        }
      }
      if (move) this.checkMovedDeploymentRelationships(declaration, move, sigma, final.deployments, final.workspace, resolver, finalResolver, relationSites, field);
      const authored: AuthoredReferenceCheck = {
        substitute: sigma,
        sites: new Map([...changedSites].map(entry => [referenceSiteKey(entry), sites.get(entry)!])),
        ...(move && { deploymentMove: { file, range: move.range } }),
      };
      return this.applyEditGroups(composed, field, names, undefined, undefined, authored);
    });
  }

  private checkMovedDeploymentRelationships(
    declaration: DeploymentDeclaration, move: DeploymentIdentityMove, sigma: Substitution, candidate: DeploymentIndex,
    workspace: WorkspaceIndex, before: DeploymentResolver, after: DeploymentResolver,
    sites: ReadonlyMap<DeploymentRelationRef, ReferenceLocation>, field: string,
  ): void {
    const bySite = new Map(candidate.relations().flatMap(relation => relation.file !== undefined && relation.node.$cstNode
      ? [[referenceSiteKey({ file: relation.file, range: relation.node.$cstNode }), relation] as const] : []));
    const present = (id: string): boolean => {
      const declarations = candidate.declarations(id);
      return declarations.length === 1 && deploymentDeclarationReported(declarations[0]!, candidate, workspace, after);
    };
    for (const [relation, site] of sites) {
      const original = relation.node.$cstNode!;
      const carried = relation.file === declaration.file && within(move.range, original.offset, original.end);
      const old = before.relationEndpointBindings(relation);
      const written = bySite.get(referenceSiteKey(site));
      const result = written && after.relationEndpointBindings(written);
      const changed = ([['source', old.source], ['target', old.target]] as const).some(([role, endpoint]) =>
        (endpoint && sigma.changes(endpoint)) || targetKey(endpoint) !== targetKey(result?.[role]));
      if (!carried && !changed) continue;
      if (!old.source || !old.target || !result?.source || !result.target ||
          targetKey(sigma.target(old.source)) !== targetKey(result.source) || targetKey(sigma.target(old.target)) !== targetKey(result.target) ||
          !present(result.source.deployment) || !present(result.target.deployment) ||
          isSameOrDescendant(result.source.deployment, result.target.deployment) || isSameOrDescendant(result.target.deployment, result.source.deployment)) {
        throw new InvalidWriteError(field, 'the move would leave an affected deployment relationship without two proven, effective, distinct non-ancestor endpoints',
          [this.deploymentWriteSite(relation.file!, original, 'relationship')]);
      }
    }
  }

  /**
   * Remove deployment node `id` with its whole subtree — child nodes,
   * instances and the relationships declared in them — together with:
   *  - every `extend <node>` block whose path is the node or a node of its
   *    subtree, in every loaded file (with what is declared in it);
   *  - every deployment relationship anywhere whose source or target
   *    resolves into the subtree (to a node or instance of it, or to an
   *    element stepped into through an instance of it).
   *
   * The node must be declared exactly once; a node declared in an `extend`
   * block is addressed by its id like any other.
   *
   * A deployment-view include / exclude item or style target that refers
   * into the subtree rejects the removal by default
   * ({@link ReferencedRemovalError} on `id`, listing every reference); with
   * `cascade: true` it is removed as for {@link removeElement} (an emptied
   * rule goes too), and the removed references are listed in `cascaded`.
   * Rejected in both modes: an id of the subtree written in an import or
   * in text the parser could not recover as a whole identifier or any dotted
   * segment, and — with `cascade` — a deployment view that would lose its
   * last `include` (D77).  The removal is rejected as well when it would
   * change what a surviving reference links to (a name that becomes unique
   * can re-target a reference written elsewhere).  The operation is atomic.
   *
   * @param id      - Deployment id of the node
   * @param options - `cascade`: remove the referencing view items (FR-001)
   * @returns The deployment relationships that were removed and, with
   *   `cascade`, the references the cascade removed.
   * @throws {ReferencedRemovalError} on `id` for a removal the references
   *   reject
   * @throws {InvalidWriteError} on `id` when no node has the id, it is an
   *   instance or it is declared more than once; when an edit would leave a
   *   file that does not parse; when a surviving reference would link to
   *   another target
   */
  removeDeploymentNode(id: string, options: RemoveOptions = {}): RemoveDeploymentNodeResult {
    const declaration = nodeDeclaration(this.deployments, id, 'id');
    return this.removeDeploymentSubtree(id, declaration, { extendBlocks: true, cascade: options.cascade === true });
  }

  /**
   * Remove deployed instance `id` together with the relationships declared
   * in its body and every deployment relationship anywhere whose source or
   * target is the instance or an element stepped into through it
   * (`prod.vm1.api.handler`).
   *
   * The instance must be declared exactly once; an instance declared in an
   * `extend` block is addressed by its id like any other.  The element it
   * deploys is not touched.  References from deployment views and from
   * unmodelled places are handled as for {@link removeDeploymentNode}: by
   * default a {@link ReferencedRemovalError} on `id`, with `cascade: true`
   * the view items go (listed in `cascaded`).  The removal is rejected when
   * it would change what a surviving reference links to (a name that
   * becomes unique can re-target a reference written elsewhere).  The
   * operation is atomic.
   *
   * @param id      - Deployment id of the instance
   * @param options - `cascade`: remove the referencing view items (FR-001)
   * @returns The deployment relationships that were removed and, with
   *   `cascade`, the references the cascade removed.
   * @throws {ReferencedRemovalError} on `id` for a removal the references
   *   reject
   * @throws {InvalidWriteError} on `id` when no instance has the id, it is a
   *   node or it is declared more than once; when an edit would leave a
   *   file that does not parse; when a surviving reference would link to
   *   another target
   */
  removeDeploymentInstance(id: string, options: RemoveOptions = {}): RemoveDeploymentInstanceResult {
    const declaration = instanceDeclaration(this.deployments, id, 'id');
    return this.removeDeploymentSubtree(id, declaration, { extendBlocks: false, cascade: options.cascade === true });
  }

  /**
   * Add a deployed instance of element `opts.element` to deployment node
   * `nodeId` and return its id (see {@link getDeploymentInstance}).  It is
   * written at the end of the body of the node's declaration (a body
   * `{ ... }` is created when the declaration has none), also when the node
   * has children in `extend` blocks: `name = instanceOf element`, or
   * `instanceOf element` without a name, with the title inline (an empty
   * title is written as `''`) and summary, description, technology, tags,
   * links, style and metadata in the body — an instance has no inline
   * technology.
   *
   * Without `name` the instance is unnamed and LikeC4 names it after the
   * last segment of `element` as written (`instanceOf app.api` is `api`);
   * that id must be free, otherwise a name has to be given.
   *
   * The write is rejected, with no file changed, when:
   *  - `name` is not one identifier or is reserved — `name`;
   *  - `element` is not an element reference, or does not resolve as
   *    LikeC4 links `instanceOf` from the node's body (the document's model
   *    scope and the root elements, then unique descendants; nodes and
   *    instances are never candidates) — `element`;
   *  - a tag is not declared, or a style value is invalid — `tags[i]`,
   *    `style.<field>`;
   *  - a link is faulty — `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string);
   *  - `file` is given — `file`;
   *  - `nodeId` is not declared, is an instance, or is declared more than
   *    once — `node`;
   *  - a node or instance of any loaded file already has the new id
   *    (children declared in `extend` blocks included) — `name`;
   *  - the new instance would change what an existing reference links to (a
   *    deployment relationship endpoint, a deployment view rule, ...), or a
   *    protected place (an import or text the parser could not recover) names its
   *    id's last segment — the given name or the one taken from `element` —
   *    as a bare identifier or the leading segment of a dotted name (FR-004,
   *    D107) — `name`.
   *
   * @param nodeId - Deployment id of the node the instance is deployed in
   * @param opts   - Element, name and properties of the new instance
   * @returns The id of the new instance.
   */
  addDeploymentInstance(nodeId: string, opts: AddDeploymentInstanceOpts): string {
    if (opts.name !== undefined) checkElementName(opts.name);
    checkReferenceInput(opts.element, 'element');
    if (opts.extend !== undefined) checkDeploymentExtendPlacement(opts.extend, nodeId, opts.file, 'node');
    checkTags(opts.tags, this.workspace);
    checkLinks(opts.links);
    checkStyle(opts.style, 'element', this.workspace);
    checkMetadata(opts.metadata);
    if (opts.file !== undefined) {
      throw new InvalidWriteError(
        'file',
        `an instance is written in the declaration of its node '${nodeId}'; file is not accepted`,
      );
    }
    const selected = opts.extend === undefined ? undefined : this.deploymentExtendPlacement(nodeId, opts.extend, 'node', 'extend');
    const node = selected ? undefined : nodeDeclaration(this.deployments, nodeId, 'node');
    const file = selected?.address.file ?? node?.file;
    if (file === undefined) throw new Error(`Internal error: declaration of '${nodeId}' has no file name`);
    if (!selected) this.requireEditable(file, 'node');
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    const element = resolver.resolveElementInput(opts.element, selected?.block.node ?? node!.node);
    if (element === undefined) {
      throw new InvalidWriteError(
        'element',
        `'${opts.element}' does not resolve to one element from '${nodeId}': instanceOf is looked up in the ` +
          `document's model scope and among the root elements, then among unique descendants ` +
          `(LikeC4 would report: Could not resolve reference)`,
      );
    }
    const name = opts.name ?? element.spelling.slice(element.spelling.lastIndexOf('.') + 1);
    const id = `${nodeId}.${name}`;
    if (this.deployments.has(id)) {
      // LikeC4 reports a duplicate for two nodes or instances of one id
      // anywhere in the project.
      throw new InvalidWriteError(
        'name',
        opts.name === undefined
          ? `the implicit id '${id}' of an unnamed instance of '${opts.element}' is already used by a node or ` +
              `instance (in a loaded file); give the instance a name`
          : `a node or instance '${id}' is already declared (in a loaded file)`,
      );
    }
    this.rejectCapturedName(name, 'element', 'name', `an instance named '${name}'`);

    const { file: _file, extend: _extend, ...props } = opts;
    const doc = this.document(file);
    const snippet = (indent: string) =>
      generateDeployedInstance({ indent, ...props, element: element.spelling }, lineEndingOf(doc.fullText));
    if (selected) {
      const beforeTarget = this.workspace.declarationName(element.fqn);
      const imported = this.workspace.importForIdentity(doc.ast, element.fqn);
      if (!beforeTarget || (splitImportedFqn(element.fqn) && !imported)) {
        throw new InvalidWriteError('element', 'the selected instance target has no unique visible declaration');
      }
      const imports = imported ? [{ file: imported.address.file, range: imported.range }] : [];
      selected.inserts.append(snippet(selected.inserts.innerIndent) + '\n');
      const edits = selected.inserts.apply([]);
      const carry = carryLocations(new Map([[file, copiedFileRanges(doc.fullText, edits)]]), true);
      this.applyAuthoredExtendEdits(new Map([[file, edits]]), 'name', (_next, catalogue, documents) => {
        const instance = this.stagedDeploymentChild(documents, selected, id, 'instance');
        const written = catalogue.entries().find(entry => entry.role === 'instance-of' && entry.node.$container?.$container === instance.node);
        const actual = written && catalogue.physicalBinding(written, true);
        if (catalogue.instanceElement(id) !== element.fqn || !sameDeploymentBindings([...imports, beforeTarget], actual, carry)) {
          throw new InvalidWriteError('element', 'the written instance would bind a different declaration');
        }
      });
      return id;
    }
    const edit = declarationBodyInsertEdit(doc, node!.node, snippet);
    const before = this.referenceSnapshot();
    const snapshot = this.snapshot();
    try {
      this.applyEditGroups(new Map([[file, [edit]]]), 'name', undefined, (_next, catalogue) => {
        if (catalogue.instanceElement(id) !== element.fqn) throw new InvalidWriteError('element', 'the written instance does not resolve to its requested element');
      });
      this.rejectChangedReferences(before, new Map([[file, insertedRanges(doc.fullText, [edit])]]), id);
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
    return id;
  }

  /**
   * Update the properties of deployed instance `id` (see
   * {@link getDeploymentInstance}).  The instance must be declared exactly
   * once; an instance declared in an `extend` block is addressed by its id
   * like any other. Edits apply to the instance's declaration.
   *
   *  - `element`: REPLACE the logical target, keeping the deployment id.
   *    A surviving reference through the instance must retain its target.
   *
   *  - `title`, `summary`, `description`, `technology`: REPLACE the
   *    instance's own values, inline and in the body.  A new title is written
   *    inline; summary, description and technology go into the body (an
   *    instance has no inline technology).
   *  - `tags`: REPLACE the instance's own tags.  LikeC4 always appends the
   *    element's tags, so they stay in the read value.
   *  - `links`: REPLACE the instance's own links.  `[]` removes them, and the
   *    element's links apply again.
   *  - `style`: MERGE per field into the instance's own style.  `style.icon`
   *    is written into the body-level `icon` when the instance has one.
   *  - `metadata`: patched on the effective map.  LikeC4 reads the
   *    instance's own map when it has one and the element's whole map
   *    otherwise; so when the instance has no own map, the element's keys
   *    are first copied into the instance, then the patch is applied —
   *    a string or list upserts a key, `null` removes it.  An own
   *    `metadata { ... }` block left without attributes is removed.
   *
   * LikeC4 cannot express an empty own map: an empty block, or values that
   * normalize to nothing, count as absent and the element's map applies
   * again.  The metadata patch is therefore accepted only when, after the
   * write, every patched key reads as requested — an upserted key with its
   * value, a `null` key absent; otherwise the call is rejected on
   * `metadata.<key>` and nothing changes.  Unpatched keys of the element can
   * come back: with own `{ tier }` and element `{ region }`, `{ tier: null }`
   * leaves the effective map `{ region }`.
   *
   * A `tags`, `links` or `metadata` update is rejected while any loaded file
   * has syntax errors ({@link validate}): the element's values that the
   * instance inherits could hide in such a file.  The operation is atomic in
   * memory.
   *
   * @param id    - Deployment id of the instance
   * @param patch - Properties to change (undefined = keep existing)
   * @returns The files that changed.
   * @throws {InvalidWriteError} on `id` when no instance has the id, it is a
   *   node or it is declared more than once (naming the declarations); on
   *   `tags[i]` / `style.<field>` for an invalid value; on
   *   `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string) for a faulty link; on `tags`,
   *   `links` or `metadata` while a file has syntax errors; on `metadata.<key>` when a
   *   patched key would not read as requested
   */
  updateDeploymentInstance(id: string, patch: UpdateDeploymentInstancePatch): UpdateDeploymentInstanceResult {
    if (Object.hasOwn(patch, 'kind')) throw new InvalidWriteError('kind', 'deployment instance updates do not accept kind reassignment');
    if (Object.hasOwn(patch, 'declarationForm')) {
      throw new InvalidWriteError('declarationForm', 'deployment instance updates do not accept declaration spelling');
    }
    if (Object.hasOwn(patch, 'textPlacement')) {
      throw new InvalidWriteError('textPlacement', 'deployment instance updates do not accept logical text placement');
    }
    const unsetField = declarationUnsetField(patch);
    if (unsetField) {
      checkDeclarationPatchFields(patch, 'deployment instance', ['element']);
      checkDeclarationTextInputs(patch);
      if (patch.element !== undefined) checkReferenceInput(patch.element, 'element');
    }
    checkTags(patch.tags, this.workspace);
    checkLinks(patch.links);
    checkDeclarationStylePatch(patch.style, 'element', this.workspace);
    checkMetadata(patch.metadata, true);
    const declaration = instanceDeclaration(this.deployments, id, 'id');
    if (declaration.file === undefined) throw new Error(`Internal error: declaration of '${id}' has no file name`);
    this.requireEditable(declaration.file, 'id');
    const metadataKeys = patch.metadata ? Object.keys(patch.metadata) : [];
    const crossField =
      patch.tags !== undefined ? 'tags' : patch.links !== undefined ? 'links' : metadataKeys.length > 0 ? 'metadata' : undefined;
    if (crossField !== undefined) {
      this.rejectFieldWhileSyntaxErrors(
        crossField,
        `'${id}'`,
        'the values the instance inherits from its element cannot be read reliably',
      );
    }

    const node = declaration.node as Parameters<typeof deployedInstanceInlineAnchor>[0];
    const { element: target, ...properties } = patch;
    let editsPatch = properties;
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    let targetEdits: TextEdit[] = [];
    let nextElement = resolver.instanceElement(declaration.node);
    if (target !== undefined) {
      checkReferenceInput(target, 'element');
      const resolved = resolver.resolveElementInput(target, declaration.node);
      if (!resolved) throw new InvalidWriteError('element', `'${target}' has no visible spelling in '${declaration.file}'`);
      if (resolved.fqn !== nextElement) targetEdits = instanceTargetEdits(declaration, resolved.spelling, unsetField !== undefined);
      nextElement = resolved.fqn;
    }
    let inheritedMetadata: MetadataSourceMap | undefined;
    let retained: MetadataMap | undefined;
    if (patch.metadata && metadataKeys.length > 0 && readContribution(declaration.node.body).metadata === undefined) {
      const element = nextElement && this.getElement(nextElement);
      const read = (element && element.metadata) || {};
      const changesEffective = Object.entries(patch.metadata).some(([key, value]) => value !== null || Object.hasOwn(read, key));
      if (!changesEffective) {
        editsPatch = { ...properties, metadata: undefined };
      } else if (element && element.metadata) {
        const origin = element.importedFrom;
        const fqn = origin?.localFqn ?? element.fqn;
        const modelFile = origin?.file ?? this.findFileContaining(fqn);
        const modelDoc = modelFile ? this.documents.get(modelFile) ?? this.providerDocuments.get(modelFile) : undefined;
        const modelBody = modelDoc && buildFqnIndex(modelDoc.ast).get(fqn)?.node.body;
        const index = origin ? this.projectIndexes!.get(origin.project)! : this.workspace;
        const extensions = index.extendBlocks(fqn).map((block) => block.node.body);
        inheritedMetadata = effectiveMetadataSource(modelBody, extensions);
        retained = element.metadata;
      }
    }
    const doc = this.document(declaration.file);
    const edits = [...targetEdits, ...updateDeclarationEdits(node, doc, editsPatch, deployedInstanceInlineAnchor(node), {
      styleIconInBodyIcon: true,
      inheritedMetadata,
    })];

    const snapshot = this.snapshot();
    const file = declaration.file;
    const replacement = targetEdits[0] && { file, range: targetEdits[0] };
    let verify: VerifyReferenceGeneration | undefined;
    if (replacement) {
      const before = this.referenceSnapshot();
      const carry = carryLocations(new Map([[file, copiedFileRanges(doc.fullText, edits)]]));
      verify = (after, catalogue) => {
        if (catalogue.instanceElement(id) !== nextElement) throw new InvalidWriteError('element', 'the written instance does not resolve to its requested element');
        const offending = changedContributionReference(before, after, carry, entry => !isReplacedReference(entry, [replacement]));
        if (offending) throw projectReferenceError(this.boundProject?.id ?? 'default', 'element', offending.entry);
      };
    }
    const groups = new Map(edits.length > 0 ? [[file, edits]] : []);
    const changedFiles = unsetField
      ? this.applyAuthoredDeclarationUpdate(groups, {
          receiver: 'deployment', id, file, range: node.$cstNode, field: unsetField,
          replaced: replacement && [replacement],
        }, verify)
      : this.applyEditGroups(groups, replacement ? 'element' : 'file', undefined, verify);
    try {
      if (patch.metadata) this.rejectUnreadMetadata(id, patch.metadata, lineEndingOf(doc.fullText), retained);
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
    return { changedFiles };
  }

  /**
   * Add a deployment relationship `source -> target` at the top level of a
   * `deployment` block chosen by `opts.file` and LikeC4's document order
   * (see {@link chooseDeploymentPlacement}); a new block is created when
   * there is none.  The connector is `->`, `<->` (`bidirectional`),
   * `-[kind]->` or `-[kind]<->`; the title is written inline (an empty title
   * as `''`), and description, technology, tags, links, metadata and style
   * in the body — LikeC4 ignores a description or technology written on the
   * relationship line.
   *
   * Each endpoint is `{ id, element? }`, as
   * {@link listDeploymentRelationships} reports endpoints:
   *  - `id` is written as given and must resolve, from the insertion point
   *    and by LikeC4's deployment scoping, to a node or an instance: a
   *    full id (`prod.eu.vm1`) or a shorter reference LikeC4 links there;
   *  - `element` steps into the element the instance deploys: the FQN of an
   *    element below it, written as the path from the instance's element
   *    (`{ id: 'prod.vm1.db', element: 'app.db.replLog' }`, with `db` an
   *    instance of `app.db`, is written `prod.vm1.db.replLog`).
   *
   * The write is rejected, with no file changed, when:
   *  - an `id` is not a reference, does not resolve to one node or instance
   *    (an unknown or ambiguous name, or a logical element), or itself steps
   *    into an element — `source.id` / `target.id`;
   *  - an `element` is not an FQN, is given on a node, is not an element
   *    below the instance's element, or the written path does not link to
   *    it — `source.element` / `target.element`;
   *  - `kind` is not a declared relationship kind, a tag is not declared,
   *    or a style value is invalid — `kind`, `tags[i]`, `style.<field>`;
   *  - a link is faulty — `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string);
   *  - a metadata key or value cannot be written — `metadata.<key>`;
   *  - `file` is not a loaded file — `file`;
   *  - the endpoints are the same node or instance, or one lies below the
   *    other (LikeC4: "Invalid parent-child relationship"; element parts do
   *    not count) — `target`.
   *
   * @param source - Source endpoint
   * @param target - Target endpoint
   * @param opts   - Kind, direction and properties of the relationship
   * `block` (CLI `--block`, batch `block`) selects a top-level deployment block
   * and its scope. Conflicting selectors fail on `block`. Syntax errors use a
   * supplied `file`, otherwise `block`. Address errors name the offending field.
   */
  addDeploymentRelationship(
    source: DeploymentEndpoint,
    target: DeploymentEndpoint,
    opts: AddDeploymentRelationshipOpts = {},
  ): void {
    checkEndpointForm(source, 'source');
    checkEndpointForm(target, 'target');
    checkDeploymentRelationshipPlacement(opts);
    if (opts.kind !== undefined) checkKind(opts.kind, 'relationship', this.workspace);
    checkTags(opts.tags, this.workspace);
    checkLinks(opts.links);
    checkStyle(opts.style, 'relationship', this.workspace);
    checkMetadata(opts.metadata);
    const addressed = opts.block === undefined ? undefined : checkPlacementAddress('deployment', opts.block,
      { file: opts.file, nested: opts.placement === 'nested' || opts.extend !== undefined }, this.documents, this.editableScope());
    if (opts.placement === 'nested') {
      this.addNestedDeploymentRelationship(source, target, opts);
      return;
    }
    const selected = opts.extend === undefined ? undefined : this.deploymentExtendPlacement(opts.extend.node, opts.extend, 'extend.node', 'extend');
    const placement = selected ? undefined : addressed ? addressedPlacement('deployment', addressed) : chooseDeploymentPlacement(this.editableDocuments(), opts.file);
    const file = selected?.address.file ?? placement!.file;
    const doc = this.document(file);
    const container = selected ? selected.block.node.body as DeploymentAstNode : placementContainer(doc, placement!);
    const where = selected ? `the selected extension in '${file}'` : `the deployment block in '${file}'`;
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    const from = endpointText(this.deployments, resolver, source, container, 'source', where, selected !== undefined);
    const to = endpointText(this.deployments, resolver, target, container, 'target', where, selected !== undefined);
    checkDeploymentRelationshipHierarchy(from.target, to.target, to.text, 'target');

    const { file: _file, extend: _extend, ...props } = opts;
    const snippet = (indent: string): string =>
      generateDeploymentRelationship({ indent, ...props, source: from.text, target: to.text }, lineEndingOf(doc.fullText));
    if (!selected) {
      if (addressed) this.checkDestinationSyntax(file, opts.file !== undefined);
      const write = () => this.applyEdit(file, deploymentInsertEdit(doc, placement!, snippet));
      if (addressed) refusedOn(destinationField(true, opts.file !== undefined, 'file'), write);
      else write();
      return;
    }
    this.addExplicitDeploymentRelationshipInExtend(selected, from.target, to.target, snippet);
  }

  private addNestedDeploymentRelationship(source: DeploymentEndpoint, target: DeploymentEndpoint, opts: AddDeploymentRelationshipOpts): void {
    if (source.element !== undefined) throw new InvalidWriteError('source.element', 'a nested source is a deployment declaration');
    const owner = singleDeclaration(this.deployments, source.id, 'source.id');
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    const site = deploymentDeclarationSite(owner);
    if (!site || !deploymentDeclarationReported(owner, this.deployments, this.workspace, resolver)) {
      throw new InvalidWriteError('source.id', 'the source declaration is not part of the deployment model');
    }
    const { file } = site;
    this.requireEditable(file, 'source.id');
    this.proveDeploymentDeclarationReceiver(owner, 'source.id');
    const from = { deployment: owner.id };
    const to = endpointText(this.deployments, resolver, target, resolver.declarationBody(owner), 'target', `the body of '${owner.id}'`, true);
    checkDeploymentRelationshipHierarchy(from, to.target, to.text, 'target');

    const expectedSource = deploymentEndpointBinding(this.referenceCatalogue(), this.deployments, from, 'source');
    const expectedTarget = deploymentEndpointBinding(this.referenceCatalogue(), this.deployments, to.target, 'target');
    const doc = this.document(file);
    const edit = declarationBodyInsertEdit(doc, owner.node, indent =>
      generateDeploymentRelationship({ ...opts, indent, source: '', target: to.text }, lineEndingOf(doc.fullText)));
    const edits = [edit];
    const carry = carryLocations(new Map([[file, copiedFileRanges(doc.fullText, edits)]]), true);
    this.applyAuthoredExtendEdits(new Map([[file, edits]]), 'source.id', (_snapshot, after, _documents, workspace, index) => {
      const writtenOwner = singleDeclaration(index, owner.id, 'source.id');
      const node = writtenOwner.node.body?.elements?.at(-1);
      const written = index.relations().find(relation => relation.node === node && relation.frames.at(-1)?.node === writtenOwner.node);
      if (!written || written.node.source !== undefined || !sameReferenceLocation(site, deploymentDeclarationSite(writtenOwner), carry)) {
        throw new InvalidWriteError('source.id', 'the relationship could not be located in the source declaration body');
      }
      verifyDeploymentRelationshipEndpoint(after, index, written.node, 'source', from, expectedSource, carry, 'source', true);
      verifyDeploymentRelationshipEndpoint(after, index, written.node, 'target', to.target, expectedTarget, carry);
      if (!deploymentRelationshipReportedEndpoints(written, index, workspace, new DeploymentResolver(index, workspace))) {
        throw new InvalidWriteError('target.id', 'the target is not part of the deployment model');
      }
    });
  }

  /**
   * Update the deployment relationship `selector` selects: by its source
   * and target endpoints as {@link listDeploymentRelationships} reports them
   * (deployment id, plus the element FQN when an endpoint steps into an
   * instance's element), optionally narrowed by kind and title (as
   * reported: own, else the kind's).  A bidirectional relationship matches
   * its endpoints in either order.
   *
   *  - `title`: REPLACE, written inline after the target (LikeC4 reads it
   *    over a title in the body).
   *  - `description`, `technology`: REPLACE, written in the body.  A
   *    description or technology on the relationship line, which LikeC4
   *    ignores, is left as written.
   *  - `tags`: REPLACE where LikeC4 reads them — on the relationship line
   *    when it has tags there, else in the body.  An empty array clears
   *    them; the kind's tags keep applying.
   *  - `links`: REPLACE.  An empty array clears them.
   *  - `metadata`: MERGE with `null` deleting a key.
   *  - `style`: MERGE per field.
   *
   *  - `identity`: changes the authored endpoints, kind, connector or direction
   *    in place. The selector still refers to the original relationship.
   *
   * A `tags`, `links`
   * or `metadata` update is rejected while any loaded file has syntax errors
   * ({@link validate}).  The operation is atomic in memory.
   *
   * @param selector - Endpoints and optional kind / title of the relationship
   * @param patch    - Properties to change (undefined = keep existing)
   * @returns The files that changed.
   * @throws {InvalidWriteError} on `source` when no relationship or several
   *   match (naming them); on `source.id`, `source.element`, `target.id`,
   *   `target.element` for a malformed endpoint; on `tags[i]`,
   *   `style.<field>`, `metadata.<key>` for an invalid value; on
   *   `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string) for a faulty link; on `tags`,
   *   `links` or `metadata` while a file has syntax errors
   */
  updateDeploymentRelationship(
    selector: DeploymentRelationshipSelector,
    patch: UpdateDeploymentRelationshipPatch,
  ): UpdateDeploymentRelationshipResult {
    checkSelectorForm(selector);
    if (patch.identity !== undefined) checkDeploymentRelationshipIdentity(patch.identity);
    checkTags(patch.tags, this.workspace);
    checkLinks(patch.links);
    checkDeclarationStylePatch(patch.style, 'relationship', this.workspace);
    checkMetadata(patch.metadata, true);
    const { relation } = this.selectDeploymentRelationship(selector);
    if (relation.file === undefined) throw new Error('Internal error: a deployment relationship without a file name');
    this.requireEditable(relation.file, 'source');

    const crossField =
      patch.tags !== undefined ? 'tags' : patch.links !== undefined ? 'links' : patch.metadata !== undefined ? 'metadata' : undefined;
    if (crossField !== undefined) {
      this.rejectFieldWhileSyntaxErrors(
        crossField,
        'a deployment relationship',
        'where LikeC4 reads them cannot be told reliably',
      );
    }

    const { title, identity, ...rest } = patch;
    const edits = relationPatchEdits(
      relation.node as Parameters<typeof relationPatchEdits>[0],
      this.document(relation.file).fullText,
      { ...rest, ...(title !== undefined && { label: title }) },
      { inlineStrings: 'body-only' },
    );
    if (identity !== undefined) return { changedFiles: this.updateDeploymentRelationshipIdentity(relation.file, relation, identity, edits) };
    return { changedFiles: this.applyEditGroups(new Map(edits.length > 0 ? [[relation.file, edits]] : [])) };
  }

  private updateDeploymentRelationshipIdentity(
    file: string, relation: DeploymentRelationRef, identity: RelationshipIdentityPatch<DeploymentEndpoint>, propertyEdits: TextEdit[],
  ): string[] {
    const node = relation.node as RelationAstNode;
    const container = relation.node.$container as DeploymentAstNode | undefined;
    const site = deploymentContainerSite(file, container);
    const original = this.deployments.relations().filter(candidate => candidate.file === file);
    const ordinal = original.indexOf(relation);
    if (!container || !site || ordinal < 0) throw new InvalidWriteError('identity', 'cannot identify the original deployment container');

    const doc = this.document(file);
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    const previous = resolver.relationEndpoints(relation);
    if (!previous) throw new InvalidWriteError('identity', 'the original deployment endpoints do not resolve');
    const catalogue = this.referenceCatalogue();
    const removed: ReferenceLocation[] = [];
    const endpoint = (role: 'source' | 'target') => {
      const field = `identity.${role}`;
      const requested = identity[role];
      const resolved = requested === undefined ? undefined : endpointText(this.deployments, resolver, requested, container, field, 'the original relationship body', true);
      const target = resolved?.target ?? previous[role];
      const binding = deploymentEndpointBinding(catalogue, this.deployments, target, field);
      const declaration = this.deployments.declarations(target.deployment)[0]!;
      if (!deploymentDeclarationReported(declaration, this.deployments, this.workspace, resolver)) {
        throw new InvalidWriteError(field + '.id', 'the endpoint is not part of the deployment model');
      }
      const changed = target.deployment !== previous[role].deployment || target.element !== previous[role].element;
      const spelling = changed ? resolved?.text : undefined;
      const old = node[role]?.$cstNode;
      if (spelling !== undefined && old) removed.push({ file, range: old });
      return { target, binding, spelling };
    };
    const source = endpoint('source');
    const target = endpoint('target');
    checkDeploymentRelationshipHierarchy(source.target, target.target, target.spelling ?? target.target.deployment, 'identity.target');
    const connector = patchedRelationshipConnector(node, identity, this.workspace);
    const keepImplicit = node.source === undefined && source.spelling === undefined;
    const edits = [...relationshipHeaderEdits(node, { source: source.spelling, target: target.spelling, connector: connector.connector },
      edit => withReferenceComments(doc.fullText, edit), 'identity'), ...propertyEdits];
    if (edits.length === 0) return [];
    const carry = carryLocations(new Map([[file, copiedFileRanges(doc.fullText, edits)]]), true);

    return this.applyAuthoredExtendEdits(new Map([[file, edits]]), 'identity', (_snapshot, after, _documents, workspace, index) => {
      const candidates = index.relations().filter(candidate => candidate.file === file);
      const written = candidates[ordinal];
      const nextContainer = written?.node.$container as DeploymentAstNode | undefined;
      if (!written || candidates.length !== original.length || container.$type !== nextContainer?.$type ||
          !sameReferenceLocation(site, deploymentContainerSite(file, nextContainer), carry)) {
        throw new InvalidWriteError('identity', 'the staged relationship is outside its original deployment container');
      }
      const applied = written.node as RelationAstNode;
      const stagedConnector = patchedRelationshipConnector(applied, {}, workspace);
      if (stagedConnector.connector !== connector.connector) {
        throw new InvalidWriteError('identity.kindForm', 'the staged relationship has a different connector');
      }
      const stagedResolver = new DeploymentResolver(index, workspace);
      if ((applied.source === undefined) !== keepImplicit ||
          (keepImplicit && stagedResolver.relationEndpointBindings(written).source?.deployment !== source.target.deployment)) {
        throw new InvalidWriteError('identity.source.id', 'the staged relationship has a different implicit owner');
      }
      verifyDeploymentRelationshipEndpoint(after, index, written.node, 'source', source.target, source.binding, carry, 'identity.source', keepImplicit);
      verifyDeploymentRelationshipEndpoint(after, index, written.node, 'target', target.target, target.binding, carry, 'identity.target');
      if (!deploymentRelationshipReportedEndpoints(written, index, workspace, stagedResolver)) {
        throw new InvalidWriteError('identity.target.id', 'the staged relationship is not part of the deployment reader');
      }
    }, { removed });
  }

  /**
   * Remove the deployment relationship `selector` selects, as for
   * {@link updateDeploymentRelationship}: by its endpoints as
   * {@link listDeploymentRelationships} reports them, optionally narrowed by
   * kind and title; a bidirectional relationship matches its endpoints in
   * either order.  The relationship's text is removed wherever it is
   * declared — at the top level of a `deployment` block, in a node or
   * instance body, or in an `extend` block; nothing else changes.
   *
   * @param selector - Endpoints and optional kind / title of the relationship
   * @returns The removed relationship, with its endpoints and title as read
   *   before the removal.
   * @throws {InvalidWriteError} on `source` when no relationship or several
   *   match (naming them); on `source.id`, `source.element`, `target.id`,
   *   `target.element` for a malformed endpoint
   */
  removeDeploymentRelationship(selector: DeploymentRelationshipSelector): RemoveDeploymentRelationshipResult {
    checkSelectorForm(selector);
    const { relation, info } = this.selectDeploymentRelationship(selector);
    this.removeDeploymentConstruct(relation.file, relation.node);
    const { source, target, title } = info;
    return { removedRelationships: [{ source, target, ...(title !== undefined && { title }) }] };
  }

  /** The deployment relationship `selector` addresses; a read (`writes: false`) also takes an address in a read-only file (D6). */
  private selectDeploymentRelationship(selector: DeploymentRelationshipSelector, writes = true) {
    return selectDeploymentRelationship(this.deployments.relations(), this.listDeploymentRelationships(), selector,
      this.workspace.fileKey, this.documents.keys(), file => this.editableFiles?.has(file) ?? true, writes);
  }

  /**
   * Add an `extend <node>` block for deployment node `nodeId` in
   * `opts.file`, contributing tags, links and metadata to the node: the
   * block is appended to the file's first `deployment` block, or to a new
   * one at the end of the file.  The target is written as the node's id
   * (`extend prod.eu`), which LikeC4 resolves as a strict path.  Only tags,
   * links and metadata are written — the grammar allows no strings or style
   * in an `extend` body.  The node's reads then include the contribution,
   * with the block in `extendedBy`.
   *
   * The write is rejected, with no file changed, when:
   *  - `nodeId` is not a reference, is not declared, is declared more than
   *    once, or is an instance (LikeC4: "ExtendDeployment allows only
   *    DeploymentNode") — `node`;
   *  - a tag is not declared, metadata cannot be written — `tags[i]`,
   *    `metadata.<key>`;
   *  - a link is faulty — `links` (not an array), `links[i].url` (no link object, a missing or invalid URL), `links[i].label` (not a string) (checked before
   *    the contributions are counted);
   *  - there is no tag, link or metadata key to contribute — `tags`;
   *  - `file` is missing or not a loaded file — `file`.
   *
   * @param nodeId - Deployment id of the node
   * @param opts   - File and contributions of the block
   * Pass `file` or `block` (CLI `--block`, batch `block`). Files must agree.
   * Always append a separate extension in the chosen block.
   * Address errors use `block` or its fields. Syntax errors with an address
   * use the supplied `file`, otherwise `block`.
   */
  addDeploymentExtend(nodeId: string, opts: AddDeploymentExtendOpts): void {
    checkReferenceForm(nodeId, 'node');
    checkTags(opts.tags, this.workspace);
    checkLinks(opts.links);
    checkMetadata(opts.metadata);
    if (!(opts.tags?.length || opts.links?.length || Object.keys(opts.metadata ?? {}).length)) {
      throw new InvalidWriteError(
        'tags',
        `an extend block of '${nodeId}' needs at least one tag, link or metadata key to contribute`,
      );
    }
    if (opts.file === undefined && opts.block === undefined) {
      throw new InvalidWriteError('file', 'the file of the extend block is required (one of the loaded files)');
    }
    const declarations = this.deployments.declarations(nodeId);
    if (declarations.length === 1 && declarations[0]!.type === 'instance') {
      throw new InvalidWriteError(
        'node',
        `'${nodeId}' is an instance; LikeC4 extends deployment nodes only (ExtendDeployment allows only DeploymentNode)`,
      );
    }
    nodeDeclaration(this.deployments, nodeId, 'node');
    const placement = opts.block === undefined ? chooseDeploymentPlacement(this.editableDocuments(), opts.file)
      : addressedPlacement('deployment', checkPlacementAddress('deployment', opts.block, { file: opts.file }, this.documents, this.editableScope()));
    if (opts.block) this.checkDestinationSyntax(placement.file, opts.file !== undefined);
    const snippet = (indent: string): string =>
      generateDeploymentExtend({ indent, node: nodeId, tags: opts.tags, links: opts.links, metadata: opts.metadata });
    const write = () => this.applyEdit(placement.file, deploymentInsertEdit(this.document(placement.file), placement, snippet));
    if (opts.block === undefined) write();
    else refusedOn(destinationField(true, opts.file !== undefined, 'file'), write);
  }

  /** Replace supplied decorations in one authored deployment node extension. */
  updateDeploymentExtend(selector: DeploymentExtendSelector, patch: ExtendContributionPatch): { changedFiles: string[] } {
    checkExtendContributionPatch(patch);
    checkExtendAddress(selector, '');
    return this.writeAuthoredExtendPatch(this.deploymentExtendPlacement(selector.node, selector, 'node', ''), patch);
  }

  /** The authored deployment node extension at `address`; a read (`writes: false`) as for {@link selectElementExtension}. */
  private deploymentExtendPlacement(node: string, address: ExtendAddress, ownerField: string, prefix: string) {
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    return selectAuthoredDeploymentExtend(this.deployments, resolver, this.documents, this.editableFiles, node, address, ownerField, prefix);
  }

  /** The authored deployment node extension at `address`, as a read selects it (see {@link readElementExtension}). */
  private readDeploymentExtend(node: string, address: ExtendAddress, ownerField: string, prefix: string) {
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    return authoredDeploymentExtendBlock(this.deployments, resolver, this.documents, undefined, node, address, ownerField, prefix, { usable: false });
  }

  private stagedDeploymentExtend(
    documents: ReadonlyMap<string, ParsedDocument>, selected: SelectedAuthoredExtend<DeploymentExtendRef>,
  ) {
    const index = new DeploymentIndex([...documents].map(([file, doc]) => ({ file, ast: doc.ast })), this.workspace.fileKey);
    const { file, occurrence } = selected.address;
    const block = extendOccurrences(index.extendBlocks(selected.block.target)).find(candidate =>
      candidate.address?.file === file && candidate.address.occurrence === occurrence)?.block;
    return { index, block };
  }

  private stagedDeploymentChild(
    documents: ReadonlyMap<string, ParsedDocument>, selected: SelectedAuthoredExtend<DeploymentExtendRef>,
    id: string, type: 'node' | 'instance',
  ) {
    const { index, block } = this.stagedDeploymentExtend(documents, selected);
    const declarations = index.declarations(id);
    const [declared] = declarations;
    const frame = declared?.frames.at(-1);
    if (!block || declarations.length !== 1 || declared?.type !== type ||
        declared.file !== selected.address.file || frame?.type !== 'extend' || frame.node !== block.node) {
      throw new InvalidWriteError('name', 'the staged declaration could not be identified in the selected deployment extension');
    }
    return declared;
  }

  private addExplicitDeploymentRelationshipInExtend(
    selected: SelectedAuthoredExtend<DeploymentExtendRef>, source: { deployment: string; element?: string },
    target: { deployment: string; element?: string }, snippet: (indent: string) => string,
  ): void {
    const { doc, address: { file }, inserts } = selected;
    const catalogue = this.referenceCatalogue();
    const expectedSource = deploymentEndpointBinding(catalogue, this.deployments, source, 'source');
    const expectedTarget = deploymentEndpointBinding(catalogue, this.deployments, target, 'target');
    inserts.append(snippet(inserts.innerIndent) + '\n');
    const edits = inserts.apply([]);
    const carry = carryLocations(new Map([[file, copiedFileRanges(doc.fullText, edits)]]), true);
    this.applyAuthoredExtendEdits(new Map([[file, edits]]), 'source', (_snapshot, after, documents) => {
      const { block, index } = this.stagedDeploymentExtend(documents, selected);
      const relation = block?.node.body?.elements?.at(-1) as DeploymentAstNode | undefined;
      if (relation?.$type !== 'DeploymentRelation') {
        throw new InvalidWriteError('source', 'the relationship could not be located in the selected deployment extension');
      }
      verifyDeploymentRelationshipEndpoint(after, index, relation, 'source', source, expectedSource, carry);
      verifyDeploymentRelationshipEndpoint(after, index, relation, 'target', target, expectedTarget, carry);
    });
  }

  /**
   * Remove the `extend <node>` block `selector` selects: by the node id
   * written after `extend` and the file, plus the 1-based `occurrence` in
   * source order when the file holds several blocks of the node.  What is
   * declared in the block goes with it, as for {@link removeDeploymentNode}:
   *  - the nodes and instances declared in it, with their subtrees and every
   *    `extend <node>` block of those subtrees in any file;
   *  - the relationships declared in it, and every deployment relationship
   *    anywhere whose source or target resolves into what is declared in it.
   *
   * The removal is rejected, with no file changed, while a rule of a
   * deployment view refers to something declared in the block (the view is
   * not edited), and when the removal would change what a surviving
   * reference links to.  The operation is atomic.
   *
   * @param selector - Node, file and optional occurrence of the block
   * @returns The deployment relationships that were removed.
   * @throws {InvalidWriteError} on `node` when it is not a reference or the
   *   file has no block of it, when a deployment view refers into the block
   *   or a surviving reference would link to another target; on `file` when
   *   the file is not loaded; on `occurrence` when it is missing for several
   *   blocks (naming them), out of range or not a positive whole number
   */
  removeDeploymentExtend(selector: DeploymentExtendSelector): RemoveDeploymentExtendResult {
    const { block, occurrence } = selectExtendBlock(this.deployments, this.documents.keys(), selector);
    const { node, file } = selector;
    const current = (): DeploymentExtendRef => {
      const found = extendBlocksIn(this.deployments, node, file)[occurrence - 1];
      if (!found) throw new Error(`Internal error: the 'extend ${node}' block is gone before its removal`);
      return found;
    };
    const roots = idsDeclaredIn(this.deployments, block);
    return this.removeDeploymentPart({
      roots,
      extendBlocks: true,
      construct: block.node,
      // Declared in the block, or in an extend block of what is declared in
      // it (removed too).
      inside: (relation) => {
        const extend = current().node;
        return (
          relation.frames.some((frame) => frame.type === 'extend' && frame.node === extend) ||
          roots.some((root) => isNestedInSubtree(relation.frames, root))
        );
      },
      locate: current,
      field: 'node',
      subject: `extend ${node}`,
      viewMessage: (references) =>
        `the 'extend ${node}' block in '${file}' cannot be removed while deployment views or global definitions refer to what is declared ` +
        `in it: ${references.join(', ')}`,
    });
  }

  // ---------------------------------------------------------------------------
  // Validation & serialization
  // ---------------------------------------------------------------------------

  /**
   * Collect the parser/lexer errors of every file (from its latest parse,
   * which always matches its current text) and perform a brace-balance
   * check (skipping string literals) on each file that parses, to catch
   * structural damage that the parser might not report as an error.
   *
   * @returns Array of error message strings (empty = all files parse cleanly)
   */
  validate(): string[] {
    const errors: string[] = [];
    for (const [filename, source] of this.sources) {
      const document = this.providerDocuments.get(filename) ?? this.document(filename);
      errors.push(...this.fileErrors(filename, source, document));
    }
    return errors;
  }

  /**
   * Check the loaded files as `likec4 validate` of LikeC4 1.60.0 does, with
   * LikeC4's own language services, and report what it reports:
   *
   * - every diagnostic of error severity, as a located record: the file
   *   name as loaded, the 1-based line and column of the diagnostic's start,
   *   and LikeC4's message (`origin: 'language-services'`); warnings are not
   *   reported;
   * - unless `layout` is `false`, an exception escaping the computation and
   *   layout of the views, as an unlocated record with the exception's
   *   message only (`origin: 'views'`).  A view LikeC4 fails to lay out
   *   without failing that step is logged by LikeC4 and is not an error, as
   *   for the command; console output LikeC4 writes during the check is
   *   discarded.  Manual layouts are not read, so layout drift never occurs.
   *
   * The sources are copied when the method is called: mutations made while
   * the check runs do not change its result, and concurrent calls, on one
   * instance or on several, are independent.  The promise rejects when the
   * check cannot run (LikeC4's services cannot be built); that is not a
   * record.  {@link validate} stays the synchronous syntax check.
   *
   * A bound mutator reports errors and layout failures from its selected
   * project, using the other loaded projects as reference context.
   *
   * @returns The records, language-service ones first in document order; empty when LikeC4 accepts the files
   */
  async validateModel(options: { layout?: boolean } = {}): Promise<ValidationRecord[]> {
    // Copied before the first await: the check sees the sources of this call.
    const files = this.serialize();
    const layout = options.layout !== false;
    if (this.boundProject && this.projectInventory) {
      return checkProjectWorkspace(files, this.projectInventory, { project: this.boundProject.id, layout });
    }
    return checkLikeC4(files, { layout });
  }

  /**
   * Return the current in-memory source texts for all files.
   */
  serialize(): Record<string, string> {
    return Object.fromEntries(this.sources);
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * Parser/lexer errors of one file, or — when it parses — a brace-balance
   * error (string literals skipped) catching structural damage the parser
   * accepts silently.  Parse errors already cover an imbalance, so the
   * balance check only runs on files that parse.
   */
  private fileErrors(filename: string, source: string, doc: ParsedDocument): string[] {
    if (doc.errors.length > 0) {
      return doc.errors.map((err) => {
        // A token without a position (the end of the input: NaN, or -1 in newer LikeC4 releases)
        // is reported at the end of the file.
        const { line, column } = hasPosition(err.line) && hasPosition(err.column) ? err : endOfFile(source);
        return `${filename}:${line}:${column}: ${err.message}`;
      });
    }
    const balanceError = checkBraceBalance(source);
    return balanceError === null ? [] : [`${filename}: ${balanceError}`];
  }

  private parseAll(): void {
    for (const [filename, source] of this.sources) {
      this.documents.set(filename, this.parser.parse(source));
    }
    this.rebuildQueries();
  }

  /**
   * Rebuild the workspace, deployment and view indices and every per-file query.
   * A change in one file can change how references in other files resolve,
   * so all of them are rebuilt together.
   */
  private rebuildQueries(): void {
    const documents = [...this.documents].map(([file, doc]) => ({ file, ast: doc.ast }));
    this.workspace = new WorkspaceIndex(documents, name => this.libraryIcons().hasCustom(name), this.boundProject && workspaceKey);
    this.projectIndexes = this.buildProjectIndexes(this.documents, this.workspace);
    this.deployments = new DeploymentIndex(documents, this.workspace.fileKey);
    this.views = new ViewIndex(documents, this.workspace.fileKey);
    this.globals = new GlobalsIndex(documents, this.workspace.fileKey);
    this.viewReferenceResolver = undefined;
    this.catalogue = undefined;
    this.unmodelled = undefined;
    this.queries = new Map();
    this.importedElements = undefined;
    this.icons = undefined;
    for (const [filename, doc] of this.documents) {
      this.queries.set(filename, new C4Query(doc.ast, this.workspace, this.presentation, this.boundProject?.config, this.views));
    }
    this.deploymentQuery = this.createDeploymentQuery();
  }

  private importedElementIndex(): NonNullable<LikeC4Mutator['importedElements']> {
    if (this.importedElements) return this.importedElements;
    const elements: NonNullable<LikeC4Mutator['importedElements']> = new Map();
    this.importedElements = elements;
    if (!this.projectIndexes || !this.projectInventory) return elements;

    const roots = new Map<string, Map<string, ImportedElementOrigin['imports'][number][]>>();
    for (const declaration of this.listImports()) {
      for (const { target, range, address } of declaration.items) {
        if (!target) continue;
        let provider = roots.get(target.project);
        if (!provider) roots.set(target.project, provider = new Map());
        let occurrences = provider.get(target.localFqn);
        if (!occurrences) provider.set(target.localFqn, occurrences = []);
        occurrences.push({ file: declaration.file, range, address });
      }
    }

    for (const [project, importedRoots] of roots) {
      const provider = this.projectIndexes.get(project)!;
      const reachable = new Map<string, ImportedElementOrigin['imports']>();
      for (const [root, imports] of importedRoots) {
        const pending = [root];
        while (pending.length > 0) {
          const localFqn = pending.pop()!;
          if (reachable.has(localFqn)) continue;
          reachable.set(localFqn, imports);
          for (const child of provider.children(localFqn)) pending.push(child);
        }
      }
      const sourceProject = this.projectInventory.find(member => member.id === project)!;
      for (const file of sourceProject.files) {
        const doc = this.documents.get(file) ?? this.providerDocuments.get(file)!;
        const query = new C4Query(doc.ast, provider, this.presentation, sourceProject.config);
        for (const localFqn of query.elementFqns()) {
          const imports = reachable.get(localFqn);
          if (!imports) continue;
          const fqn = `@${project}.${localFqn}`;
          if (!elements.has(fqn)) elements.set(fqn, { query, origin: { project, file, localFqn, imports } });
        }
      }
    }
    return elements;
  }

  private buildProjectIndexes(documents: ReadonlyMap<string, ParsedDocument>, selected: WorkspaceIndex): ReadonlyMap<string, WorkspaceIndex> | undefined {
    if (!this.projectInventory) return undefined;
    const loaded = (file: string) => documents.get(file) ?? this.providerDocuments.get(file)!;
    const indexes = new Map(this.projectInventory.map(project => {
      const index = project.id === this.boundProject?.id
        ? selected
        : new WorkspaceIndex(project.files.map(file => ({
          file,
          ast: loaded(file).ast,
        })), name => this.libraryIcons().hasCustom(name), workspaceKey);
      return [project.id, index];
    }));
    for (const { id, files } of this.projectInventory) {
      const index = indexes.get(id)!;
      for (const file of files) {
        const document = loaded(file);
        const imports = readImportDeclarations(document, file, id, undefined, indexes);
        index.bindDocumentImports(document.ast, importBindings(imports), indexes, imports);
      }
    }
    return indexes;
  }

  /**
   * Deployment reads over the current indices.  An instance inherits from
   * the element {@link getElement} reports: the first declaration of the
   * FQN in file order.
   */
  private createDeploymentQuery(): DeploymentQuery {
    const nodes = new Map<string, unknown>();
    for (const doc of this.documents.values()) {
      forEachElementDeclaration(doc.ast, (node, fqn) => {
        if (!nodes.has(fqn)) nodes.set(fqn, node);
      });
    }
    const elements: DeploymentElementSource = {
      info: (fqn) => this.getElement(fqn),
      node: (fqn) => nodes.get(fqn),
    };
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    return new DeploymentQuery(this.deployments, this.workspace, resolver, elements, this.presentation);
  }

  /**
   * Filenames of the relations matching `matcher`, one entry per match, in
   * file order.  Matches by absolute FQN in any file take precedence over
   * matches by reference text as written — the same precedence the per-file
   * edit builders apply, so the file chosen here holds the relation they
   * select.
   */
  /**
   * The one model relationship `selector` addresses, searched in every loaded
   * file in LikeC4's document order (see `selectRelationship` of
   * `relationship-selector.ts`).
   *
   * @throws {InvalidWriteError} when nothing matches
   * @throws {RelationshipAmbiguityError} when more than one relationship matches
   */
  private selectRelationship(selector: RelationshipSelector): SelectedRelationship {
    const documents = this.views.documents.map(({ file }) => {
      if (file === undefined) throw new Error('Internal error: a loaded document has no file name');
      return { file, doc: this.document(file) };
    });
    return selectRelationship(documents, selector, this.workspace);
  }

  /**
   * The body whose metadata blocks `owner` selects, its file and the
   * owner's subjects (lc4m-15.79 ИНВ-10, ИНВ-7; D6): step 3 of the validation
   * order, and in mode `write` step 4.  The selection is that of the owner's
   * existing update; its refusals come under `owner.<key>` (the field itself
   * for a scalar selector).  Mode `write` adds that update's editability
   * checks, the `shared` consent and the refusal of a file with syntax
   * errors; mode `read` applies none of them.
   *
   * @param owner - An owner whose shape `checkMetadataOwnerShape` accepted
   * @throws {MetadataOccurrenceError} `owner-not-found` on `owner.<key>` when
   *   the element has no local declaration; `unusable-file` on `owner` for a
   *   non-extension body in a file with syntax errors (write only)
   * @throws {InvalidWriteError} the selection's own refusals, prefixed
   */
  private resolveMetadataOwner(owner: MetadataOwner, mode: 'read' | 'write'): ResolvedMetadataOwner {
    const key = Object.keys(owner)[0] as MetadataOwnerKey;
    try {
      return this.selectMetadataOwner(owner, key, mode === 'write');
    } catch (error) {
      if (error instanceof MetadataOccurrenceError || !(error instanceof InvalidWriteError)) throw error;
      throw withFieldPrefix(error, 'owner.' + key, key === 'element' || key === 'deploymentNode' || key === 'deploymentInstance');
    }
  }

  private selectMetadataOwner(owner: MetadataOwner, key: MetadataOwnerKey, writes: boolean): ResolvedMetadataOwner {
    switch (key) {
      case 'element': {
        const fqn = owner.element!;
        const site = this.elementSubjectSite(fqn);
        if (!site) throw new MetadataOccurrenceError('owner.element', 'owner-not-found', `no local declaration of '${fqn}' in the loaded files`);
        if (writes) this.requireWritableOwnerFile(site.file, 'fqn');
        return { file: site.file, body: site.node as BodyOwnerNode, subjects: [site] };
      }
      case 'elementExtend': {
        const selector = owner.elementExtend!;
        const selected = writes ? this.selectElementExtension(selector) : this.readElementExtension(selector);
        const site = this.elementSubjectSite(selector.fqn);
        if (!site) throw new Error(`Internal error: the extended element '${selector.fqn}' has no declaration`);
        return { file: selected.address.file, body: selected.block.node as BodyOwnerNode, subjects: [site] };
      }
      case 'relationship': {
        const selector = owner.relationship!;
        const { file, relation } = this.selectRelationship(selector);
        if (writes) this.requireWritableOwnerFile(file, selector.position === undefined ? 'source' : 'position');
        const identity = relationIdentity(relation);
        const site: MetadataSubjectSite = {
          type: 'relationship', file, node: relation.node as MetadataSubjectNode,
          identity: relationshipSubjectIdentity(identity.sourceFqn, identity.targetFqn, identity.isBidirectional, identity.kind, identity.title),
        };
        return { file, body: relation.node as BodyOwnerNode, subjects: [site] };
      }
      case 'relationshipExtend': {
        const selected = writes
          ? this.selectRelationshipExtension(owner.relationshipExtend!)
          : this.selectRelationshipExtension(owner.relationshipExtend!, false);
        const subjects = selected.recipients.map((member): MetadataSubjectSite => ({
          type: 'relationship', file: member.file, node: member.node as MetadataSubjectNode,
          identity: relationshipSubjectIdentity(member.source?.fqn ?? member.sourceText, member.target?.fqn ?? member.targetText,
            member.node.isBidirectional === true, relationKind(member.node), relationTitle(member.node)),
        }));
        return { file: selected.address.file, body: selected.block.node as BodyOwnerNode, subjects };
      }
      case 'deploymentNode':
      case 'deploymentInstance': {
        const id = (key === 'deploymentNode' ? owner.deploymentNode : owner.deploymentInstance)!;
        const declaration = key === 'deploymentNode' ? nodeDeclaration(this.deployments, id, 'id') : instanceDeclaration(this.deployments, id, 'id');
        const { file } = declaration;
        if (file === undefined) throw new Error(`Internal error: declaration of '${id}' has no file name`);
        if (writes) this.requireWritableOwnerFile(file, 'id');
        const site: MetadataSubjectSite = { type: key, file, node: declaration.node as MetadataSubjectNode, identity: { type: key, id } };
        return { file, body: declaration.node as BodyOwnerNode, subjects: [site] };
      }
      case 'deploymentExtend': {
        const selector = owner.deploymentExtend!;
        const selected = writes
          ? this.deploymentExtendPlacement(selector.node, selector, 'node', '')
          : this.readDeploymentExtend(selector.node, selector, 'node', '');
        const [declaration] = this.deployments.declarations(selector.node);
        if (declaration?.file === undefined) throw new Error(`Internal error: the extended node '${selector.node}' has no declaration`);
        const site: MetadataSubjectSite = {
          type: 'deploymentNode', file: declaration.file, node: declaration.node as MetadataSubjectNode,
          identity: { type: 'deploymentNode', id: selector.node },
        };
        return { file: selected.address.file, body: selected.block.node as BodyOwnerNode, subjects: [site] };
      }
      case 'deploymentRelationship': {
        const { relation, info } = this.selectDeploymentRelationship(owner.deploymentRelationship!, writes);
        const { file } = relation;
        if (file === undefined) throw new Error('Internal error: a deployment relationship without a file name');
        if (writes) this.requireWritableOwnerFile(file, 'source');
        const site: MetadataSubjectSite = { type: 'deploymentRelationship', file, node: relation.node as MetadataSubjectNode, identity: deploymentRelationshipIdentity(info) };
        return { file, body: relation.node as BodyOwnerNode, subjects: [site] };
      }
    }
  }

  /** The declaration of element `fqn` its existing metadata update edits: in the first file holding it, in load order. */
  private elementSubjectSite(fqn: string): MetadataSubjectSite | undefined {
    const file = this.findFileContaining(fqn);
    const node = file === null ? undefined : buildFqnIndex(this.document(file).ast).get(fqn)?.node;
    if (file === null || !node) return undefined;
    return { type: 'element', file, node: node as MetadataSubjectNode, identity: { type: 'element', fqn } };
  }

  /** The write checks of a non-extension owner's file: editable, then free of syntax errors (ИНВ-10). */
  private requireWritableOwnerFile(file: string, field: string): void {
    this.requireEditable(file, field);
    const doc = this.document(file);
    if (doc.errors.length > 0) {
      throw new MetadataOccurrenceError('owner', 'unusable-file', `'${file}' has syntax errors`, syntaxDiagnostics(file, doc));
    }
    const imbalance = checkBraceBalance(doc.fullText);
    if (imbalance !== null) throw new MetadataOccurrenceError('owner', 'unusable-file', `'${file}' has syntax errors: ${imbalance}`);
  }

  /**
   * Each subject with its effective metadata in the current state, ordered
   * by file (LikeC4 document order), then position (lc4m-15.79 ИНВ-7, D12).
   */
  private metadataSubjects(sites: readonly MetadataSubjectSite[]): MetadataSubjectReport[] {
    const reads = this.subjectReads();
    return this.orderedSubjects(sites.map(site => ({ site, entry: this.metadataSubjectEntry(site, reads) })));
  }

  /**
   * The reads a subject report needs in the current state, each built at
   * most once per file and state, whatever the number of subjects: the
   * relationships of a file by declaration range and direction, the element
   * declarations of a file, the deployment ids by declaration, the deployment
   * relationships by file and offset, and the declarations of a file by type
   * and offset.
   */
  private subjectReads(): SubjectReads {
    const relationships = new Map<string, Map<string, RelationshipInfo>>();
    const elements = new Map<string, Map<object, string>>();
    const declarations = new Map<string, Map<string, MetadataSubjectNode>>();
    let deploymentIds: Map<object, string> | undefined;
    let deploymentRelationships: Map<string, DeploymentRelationshipInfo> | undefined;
    const relationshipKey = (offset: number, end: number, bidirectional: boolean) => `${offset}:${end}:${bidirectional}`;
    return {
      relationship: (file, range, bidirectional) => {
        let byKey = relationships.get(file);
        if (!byKey) {
          byKey = new Map();
          for (const info of this.queries.get(file)?.getRelationships() ?? []) {
            byKey.set(relationshipKey(info.sourceRange.offset, info.sourceRange.end, info.bidirectional), info);
          }
          relationships.set(file, byKey);
        }
        return byKey.get(relationshipKey(range.offset, range.end, bidirectional));
      },
      elementFqn: (file, node) => {
        let byNode = elements.get(file);
        if (!byNode) {
          const found = new Map<object, string>();
          forEachElementDeclaration(this.document(file).ast, (declared, id) => found.set(declared as object, id));
          elements.set(file, byNode = found);
        }
        return byNode.get(node);
      },
      deploymentId: (node) => {
        if (!deploymentIds) {
          deploymentIds = new Map();
          for (const id of this.deployments.ids()) {
            for (const declaration of this.deployments.declarations(id)) deploymentIds.set(declaration.node as object, id);
          }
        }
        return deploymentIds.get(node);
      },
      deploymentRelationship: (file, offset) => {
        deploymentRelationships ??= new Map(this.listDeploymentRelationships().map(info => [`${info.file}:${info.sourceRange.offset}`, info]));
        return deploymentRelationships.get(`${file}:${offset}`);
      },
      declarationAt: (file, type, offset) => {
        let byKey = declarations.get(file);
        if (!byKey) {
          byKey = new Map();
          for (const node of AstUtils.streamAst(this.document(file).ast as AstNode)) {
            const key = `${node.$type}:${node.$cstNode?.offset}`;
            if (node.$cstNode && !byKey.has(key)) byKey.set(key, node as MetadataSubjectNode);
          }
          declarations.set(file, byKey);
        }
        return byKey.get(`${type}:${offset}`);
      },
    };
  }

  /**
   * The subjects of `before` after a write: each declaration is found again
   * at its start offset carried through the applied edits, its range taken
   * from the new parse, and read as before (lc4m-15.79 ИНВ-7, US-9, D12).
   * Never refuses.
   *
   * @param before  - The subjects read before the write
   * @param sources - The texts the write was applied to, by file
   * @param applied - The edits the write applied, by file
   */
  private subjectChanges(
    before: readonly MetadataSubjectReport[],
    sources: ReadonlyMap<string, string>,
    applied: ReadonlyMap<string, readonly TextEdit[]>,
  ): MetadataSubjectChange[] {
    const reads = this.subjectReads();
    const writtenByFile = new Map<string, readonly TextEdit[]>();
    const writtenIn = (file: string): readonly TextEdit[] => {
      let written = writtenByFile.get(file);
      if (!written) {
        const source = sources.get(file);
        const edits = applied.get(file);
        written = source === undefined || edits === undefined ? [] : withLineEnding(edits, lineEndingOf(source));
        writtenByFile.set(file, written);
      }
      return written;
    };
    const after = before.map(({ site, entry }) => {
      const written = writtenIn(site.file);
      const start = site.node.$cstNode?.offset ?? entry.sourceRange.offset;
      const offset = carriedOffset(start, written);
      const node = reads.declarationAt(site.file, site.node.$type, offset);
      const identity = subjectIdentity(entry);
      const report: MetadataSubjectReport = node
        ? { site: { ...site, node, identity }, entry: this.metadataSubjectEntry({ ...site, node, identity }, reads) }
        : {
          site,
          entry: {
            ...identity, file: site.file, present: false, metadata: {},
            sourceRange: textRange(this.document(site.file).fullText, offset, carriedOffset(entry.sourceRange.end, written)),
          } as MetadataSubjectEntry,
        };
      return { report, before: entry.metadata };
    });
    const order = new Map(this.orderedSubjects(after.map(item => item.report)).map((report, index) => [report, index]));
    return after
      .sort((a, b) => order.get(a.report)! - order.get(b.report)!)
      .map(({ report: { entry }, before: previous }) => {
        const { metadata, ...subject } = entry;
        return { ...subject, before: previous, after: metadata, changed: !sameMetadata(previous, metadata) } as MetadataSubjectChange;
      });
  }

  /**
   * `reports` ordered by file in LikeC4's document order (the workspace
   * index's merge order, independent of the order files were given), then
   * declaration offset (ИНВ-7).
   */
  private orderedSubjects(reports: readonly MetadataSubjectReport[]): MetadataSubjectReport[] {
    const rank = new Map<string, number>();
    for (const { file } of this.workspace.documents) if (file !== undefined && !rank.has(file)) rank.set(file, rank.size);
    for (const file of this.documents.keys()) if (!rank.has(file)) rank.set(file, rank.size);
    return [...reports].sort((a, b) =>
      rank.get(a.entry.file)! - rank.get(b.entry.file)! || a.entry.sourceRange.offset - b.entry.sourceRange.offset);
  }

  /**
   * The subject declared by `site.node`, with whether the SDK model has it
   * and its effective metadata as the existing read of its type returns it;
   * `site.identity` stands for the identity when that read does not report
   * the subject (ИНВ-7).
   */
  private metadataSubjectEntry(site: MetadataSubjectSite, reads: SubjectReads): MetadataSubjectEntry {
    const { file, node, identity } = site;
    const sourceRange = toSourceRange(node.$cstNode);
    const absent = { ...identity, file, sourceRange, present: false, metadata: {} } as MetadataSubjectEntry;
    switch (site.type) {
      case 'element': {
        const fqn = reads.elementFqn(file, node);
        const info = fqn === undefined ? null : this.getElement(fqn);
        if (fqn === undefined || !info) return absent;
        return { type: 'element', fqn, file, sourceRange, present: true, metadata: info.metadata ?? {} };
      }
      case 'relationship': {
        const info = reads.relationship(file, sourceRange, (node as { isBidirectional?: boolean }).isBidirectional === true);
        if (!info) return absent;
        return {
          ...relationshipSubjectIdentity(info.sourceFqn, info.targetFqn, info.bidirectional, info.kind, info.title),
          file, sourceRange, present: true, metadata: info.metadata ?? {},
        };
      }
      case 'deploymentNode':
      case 'deploymentInstance': {
        const id = reads.deploymentId(node);
        if (id === undefined) return absent;
        const info = site.type === 'deploymentNode' ? this.getDeploymentNode(id) : this.getDeploymentInstance(id);
        return { type: site.type, id, file, sourceRange, present: info !== null, metadata: info?.metadata ?? {} };
      }
      case 'deploymentRelationship': {
        const info = reads.deploymentRelationship(file, sourceRange.offset);
        if (!info) return absent;
        return { ...deploymentRelationshipIdentity(info), file, sourceRange, present: true, metadata: info.metadata ?? {} };
      }
    }
  }

  /**
   * Throw, naming every syntax error, when any loaded file does not parse:
   * `extend` blocks in such a file cannot be located reliably.
   */
  private rejectWhileSyntaxErrors(what: string): void {
    const errors = this.validate();
    if (errors.length === 0) return;
    throw new Error(
      `Cannot update ${what}: extend blocks of loaded files ` +
        `cannot be located reliably while files have syntax errors:\n` +
        errors.map((e) => `  ${e}`).join('\n'),
    );
  }

  /**
   * Throw an {@link InvalidWriteError} on `field`, naming every syntax error,
   * when any loaded file does not parse: `extend` blocks in such a file
   * cannot be located reliably, so a value they may contribute cannot be
   * replaced.
   *
   * @param target - The construct being updated, for the message
   * @param reason - Why the value depends on every file, for the message
   */
  private rejectFieldWhileSyntaxErrors(
    field: string,
    target: string,
    reason = 'extend blocks of loaded files cannot be located reliably',
  ): void {
    const errors = this.validate();
    if (errors.length === 0) return;
    throw new InvalidWriteError(
      field,
      `cannot be updated on ${target} while files have syntax errors: ${reason} (${errors.join('; ')})`,
    );
  }

  /**
   * Throw when a metadata key patched on instance `id` does not read as
   * requested after the write (D14): an upserted key must read with its
   * value as LikeC4 normalizes it, a `null` key must be absent.  LikeC4
   * cannot express an empty own map — the element's map applies again — so
   * such a patch cannot be honoured.
   *
   * @throws {InvalidWriteError} on `metadata.<key>` for the first such key
   */
  private rejectUnreadMetadata(id: string, patch: MetadataPatch, lineEnding: ReturnType<typeof lineEndingOf>, retained?: MetadataMap): void {
    const metadata = this.getDeploymentInstance(id)?.metadata ?? {};
    for (const [key, value] of Object.entries(patch)) {
      const read = Object.hasOwn(metadata, key) ? metadata[key] : undefined;
      const expected = value === null ? undefined : normalizedMetadataValue(value, lineEnding);
      // An upsert must read as a value: one that normalizes to nothing never does.
      const honoured = value === null ? read === undefined : expected !== undefined && JSON.stringify(read) === JSON.stringify(expected);
      if (honoured) continue;
      throw new InvalidWriteError(
        `metadata.${key}`,
        value === null
          ? `removing '${key}' would leave '${id}' without its own metadata, and LikeC4 then reads the element's ` +
              `map, where '${key}' is ${JSON.stringify(read)}: an instance's metadata override cannot be empty`
          : `${JSON.stringify(value)} would ${read === undefined ? 'not be read' : `read as ${JSON.stringify(read)}`} on '${id}': LikeC4 drops values that ` +
              `are empty after trimming, and an instance's metadata override cannot be empty`,
      );
    }
    if (!retained) return;
    const unpatched = Object.keys(retained).filter((key) => !Object.hasOwn(patch, key));
    const written = Object.keys(metadata).filter((key) => !Object.hasOwn(patch, key));
    for (const [index, key] of unpatched.entries()) {
      if (written[index] === key && JSON.stringify(metadata[key]) === JSON.stringify(retained[key])) continue;
      throw new InvalidWriteError(`metadata.${key}`, `copying inherited metadata to '${id}' would change its value or order`);
    }
  }

  /**
   * Apply edit groups (file → edits computed against the current documents)
   * atomically: when any file fails, every file is restored and the error is
   * rethrown.
   *
   * @returns The files whose text changed, in load order.
   */
  private applyEditGroups(
    editsByFile: Map<string, TextEdit[]>, field = 'file', moved?: MovedDeclarations, verify?: VerifyReferenceGeneration | 'syntaxOnly',
    strict?: DeclarationReferenceCheck, authored?: AuthoredReferenceCheck,
    verification?: VerifyProjectEdit | ProjectEditVerification,
  ): string[] {
    const verifyProjects = typeof verification === 'function' ? verification : verification?.each;
    for (const file of editsByFile.keys()) this.requireEditable(file, field);
    const staged = new Map<string, ParsedDocument>();
    const copies = new Map<string, SourceCopy[]>();
    for (const [file, source] of this.sources) {
      const edits = editsByFile.get(file);
      if (edits === undefined) continue;
      const written = withLineEnding(edits, lineEndingOf(source));
      const updated = applyEdits(source, written);
      if (updated === source) {
        if (!strict) this.checkEditedDocument(file, source, this.document(file));
      } else {
        staged.set(file, this.parseEdited(file, updated));
        if (this.boundProject || strict || authored || verifyProjects) copies.set(file, sourceCopies(source, 0, source.length, written));
      }
    }
    if (staged.size === 0) return [];
    const carry = carryLocations(copies, strict !== undefined || authored !== undefined);
    if (verify !== 'syntaxOnly' && this.boundProject) {
      this.rejectUnstableProjectReferences(staged, carry, field, moved, verify, strict, authored, verification);
    }
    else if (verify !== 'syntaxOnly' && (verify || strict || authored || verifyProjects)) {
      const documents = new Map([...this.documents, ...staged]);
      const next = planGeneration(documents);
      if (typeof verify === 'object') {
        const changes = verify.compare(next.snapshot).map(change => ({ ...change, project: 'default' }));
        if (changes.length) throw strictReferenceError(verify, 'default', changes);
      } else {
        verify?.(next.snapshot, next.catalogue, documents, next.workspace, next.deployments);
      }
      verifyProjects?.('default', this.documents, documents, this.workspace, next.workspace, carry);
      // The only interpretation is verified: its refusals precede the other checks, as on the bound path.
      if (typeof verification === 'object') verification.complete();
      if (authored?.checksUnresolvedReceivers) {
        rejectNewExtensionReceivers(this.documents, documents, this.workspace, next.workspace, carry, field);
      }
      if (strict || authored) {
        const before = { snapshot: this.referenceSnapshot(), catalogue: this.referenceCatalogue(), workspace: this.workspace, deployments: this.deployments, views: this.views };
        if (strict) this.rejectUnprovenDeclarationReferences(before, next, carry, strict, 'default');
        if (authored) requireAuthoredBindings(before, next, carry, field, 'default', authored, moved);
      }
    }
    const previous = this.snapshot();
    try {
      for (const [file, doc] of staged) {
        this.sources.set(file, doc.fullText);
        this.documents.set(file, doc);
        this.revisions.set(file, (this.revisions.get(file) ?? 0) + 1);
      }
      this.rebuildQueries();
    } catch (error) {
      this.restore(previous);
      throw error;
    }
    return [...staged.keys()];
  }

  /**
   * The Binding rule check of one view identity write (lc4m-59 P1, P2):
   * its interpretations are the flat `'default'`, or the projects of the
   * workspace; an interpretation before the write is read from the current
   * state (the selected project, a flat mutator) or planned from the
   * project's documents.
   */
  private viewBindingCheck(): ViewBindingCheck {
    const planned = new Map<string, Interpretation>();
    const projects = this.boundProject ? this.projectInventory!.map(({ id, files }) => ({ id, files })) : undefined;
    return new ViewBindingCheck(projects, (project) => {
      let interpretation = planned.get(project);
      if (!interpretation) {
        interpretation = this.interpretationBefore(project);
        planned.set(project, interpretation);
      }
      return interpretation;
    });
  }

  /** The interpretation `project` (or the flat `'default'`) of the current documents. */
  private interpretationBefore(project: string): Interpretation {
    if (!this.boundProject || project === this.boundProject.id) {
      return {
        project, documents: this.boundProject ? this.projectDocuments(project, this.documents) : this.documents,
        catalogue: this.referenceCatalogue(), snapshot: this.referenceSnapshot(), views: this.views, projectAware: this.boundProject !== undefined,
      };
    }
    const documents = this.projectDocuments(project, this.documents);
    return { project, documents, ...planGeneration(documents, this.projectIndexes!.get(project), project), projectAware: true };
  }

  /** The documents project `project` reads, from `documents` and the provider documents. */
  private projectDocuments(project: string, documents: ReadonlyMap<string, ParsedDocument>): Map<string, ParsedDocument> {
    const { files } = this.projectInventory!.find(({ id }) => id === project)!;
    return new Map(files.map((file) => [file, documents.get(file) ?? this.providerDocuments.get(file)!]));
  }

  /**
   * The verification of a staged view identity write by `check` (pass it
   * to {@link applyEditGroups}): in each interpretation it checks for a
   * write of `files` ({@link ViewBindingCheck.checkedInterpretations}), the Binding rule over the staged documents, with what `staged`
   * gives for the staged carry — the text moved and rewritten on purpose,
   * and the edited declaration's key token before and after the write;
   * then, after every interpretation, the refusals it recorded, on `field`.
   */
  private viewBindingVerification(
    check: ViewBindingCheck, field: string, files: Iterable<string>,
    staged: (carry: CarryReferenceLocation) => { rewritten: Omit<RewrittenText, 'carry'>; edited: EditedDeclaration; newClause?: NewClause },
    complete?: () => void,
    inspect?: (now: Interpretation, carry: CarryReferenceLocation) => InvalidWriteError | undefined,
  ): ProjectEditVerification {
    const affected = new Set(check.checkedInterpretations(files));
    // A refusal `inspect` finds in a prospective interpretation precedes every other.
    let inspected: InvalidWriteError | undefined;
    return {
      each: (project, current, prospective, before, after, carry) => {
        if (!affected.has(project)) return;
        const projectAware = this.boundProject !== undefined;
        const was = !this.boundProject || project === this.boundProject.id
          ? this.interpretationBefore(project)
          : { project, documents: current, ...planGeneration(current, before, project), projectAware };
        const now = { project, documents: prospective, ...planGeneration(prospective, after, project), projectAware };
        const { rewritten, edited, newClause } = staged(carry);
        check.requireBindingRule(was, now, { ...rewritten, carry }, edited);
        if (newClause && check.affectedInterpretations([newClause.view.file]).includes(project)) check.recordNewClause(now, newClause);
        inspected ??= inspect?.(now, carry);
      },
      complete: () => {
        if (inspected) throw inspected;
        if (complete) complete();
        else {
          check.rejectNewClause(field);
          check.rejectDivergentBindings(field);
        }
      },
    };
  }

  /** Check all contributions against their own indexes before publishing the staged documents. */
  private rejectUnstableProjectReferences(
    staged: ReadonlyMap<string, ParsedDocument>,
    carry: CarryReferenceLocation,
    field: string,
    moved?: MovedDeclarations,
    verify?: VerifyReferenceGeneration,
    strict?: DeclarationReferenceCheck,
    authored?: AuthoredReferenceCheck,
    verification?: VerifyProjectEdit | ProjectEditVerification,
  ): void {
    const verifyProjects = typeof verification === 'function' ? verification : verification?.each;
    const selectedComparison = typeof verification === 'object' ? verification.selectedComparison : undefined;
    // A verification of every interpretation sees each project before any refusal of one (lc4m-59 P1).
    const complete = typeof verification === 'object' ? verification.complete : undefined;
    let deferred: InvalidWriteError | undefined;
    const documents = new Map([...this.documents, ...staged]);
    const workspace = new WorkspaceIndex([...documents].map(([file, parsed]) => ({ file, ast: parsed.ast })), undefined, workspaceKey);
    const indexes = this.buildProjectIndexes(documents, workspace)!;
    const carryDeclaration = carryMovedDeclarations(carry, moved);
    const changes: StrictReferenceViolation[] = [];
    for (const project of this.projectInventory!) {
      const selected = project.id === this.boundProject!.id;
      const current = new Map(project.files.map(file => [file, this.documents.get(file) ?? this.providerDocuments.get(file)!]));
      const prospective = new Map(project.files.map(file => [file, documents.get(file) ?? this.providerDocuments.get(file)!]));
      const before = selected
        ? { snapshot: this.referenceSnapshot(), catalogue: this.referenceCatalogue(), workspace: this.workspace, deployments: this.deployments, views: this.views }
        : planGeneration(current, this.projectIndexes!.get(project.id), project.id);
      const after = planGeneration(prospective, indexes.get(project.id), project.id);
      if (selected && typeof verify === 'function') verify(after.snapshot, after.catalogue, documents, after.workspace, after.deployments);
      verifyProjects?.(project.id, current, prospective, before.workspace, after.workspace, carry);
      try {
        if (strict) this.rejectUnprovenDeclarationReferences(before, after, carry, strict, project.id);
        if (authored) {
          if (authored.checksUnresolvedReceivers) {
            rejectNewExtensionReceivers(current, prospective, before.workspace, after.workspace, carry, field);
          }
          requireAuthoredBindings(before, after, carry, field, project.id, selected ? authored : { ...authored, substitute: undefined }, moved);
          continue;
        }
        if (selected && selectedComparison) {
          selectedComparison({ current, prospective }, before, after, carry);
          continue;
        }
        const protects = (entry: CatalogueEntry) =>
          !isReplacedReference(entry, strict?.replaced) &&
          (!selected || !this.editableFiles!.has(entry.file) || entry.importBinding !== undefined || entry.role === 'import-item');
        if (typeof verify === 'object') {
          // The selected snapshot and the physical check can both report the same shared or imported site.
          const reported = new Set<CatalogueEntry>();
          if (selected) {
            for (const change of verify.compare(after.snapshot)) {
              changes.push({ ...change, project: project.id });
              reported.add(change.original);
            }
          }
          for (const { old, current } of changedContributionReferences(
            before.snapshot, after.snapshot, carry, protects, carryDeclaration, { newlyResolved: true },
          )) {
            if (!reported.has(old.entry)) {
              changes.push({ project: project.id, original: old.entry, before: old.target, after: current?.target });
            }
          }
          continue;
        }
        const offending = changedContributionReference(before.snapshot, after.snapshot, carry, protects, carryDeclaration);
        if (!offending) continue;
        throw projectReferenceError(project.id, field, offending.entry);
      } catch (error) {
        if (!complete || !(error instanceof InvalidWriteError)) throw error;
        deferred ??= error;
      }
    }
    complete?.();
    if (deferred) throw deferred;
    if (typeof verify === 'object' && changes.length) throw strictReferenceError(verify, this.boundProject!.id, changes);
  }

  private applyAuthoredDeclarationUpdate(
    edits: Map<string, TextEdit[]>, subject: DeclarationReferenceCheck, verify?: VerifyReferenceGeneration,
  ): string[] {
    for (const file of edits.keys()) {
      if (file !== subject.file) this.requireEditable(file);
    }
    return refusedOn(subject.field, () => this.applyEditGroups(edits, subject.field, undefined, verify, subject));
  }

  private applyAuthoredExtendEdits(
    edits: Map<string, TextEdit[]>, field: string, verify?: VerifyReferenceGeneration, authored: AuthoredReferenceCheck = {},
  ): string[] {
    return refusedOn(field, () => this.applyEditGroups(edits, field, undefined, verify, undefined, authored));
  }

  private rejectUnprovenDeclarationReferences(
    before: ReturnType<typeof planGeneration>, after: ReturnType<typeof planGeneration>,
    carry: CarryReferenceLocation, subject: DeclarationReferenceCheck, project: string,
  ): void {
    const local = before.catalogue.documents.some(({ file }) => file === subject.file);
    const owners = new Set(this.projectInventory?.filter(({ files }) => files.includes(subject.file)).map(({ id }) => id));
    const modelMatches = (fqn: string): boolean => {
      if (subject.receiver !== 'model') return false;
      const origin = splitImportedFqn(fqn);
      return (origin ? owners.has(origin.project) : local) && isSameOrDescendant(origin?.localFqn ?? fqn, subject.id);
    };
    const affectsTarget = (target: CatalogueTarget | undefined): boolean => {
      if (!target) return false;
      if ('model' in target) return modelMatches(target.model);
      if (!('deployment' in target)) return false;
      if (subject.receiver === 'deployment') return local && isSameOrDescendant(target.deployment, subject.id);
      const deployed = target.element ?? before.catalogue.instanceElement(target.deployment);
      return deployed !== undefined && modelMatches(deployed);
    };
    const candidates = subject.receiver === 'model' ? this.subtreeFqns(subject.id)
      : this.deployments.ids().filter(id => isSameOrDescendant(id, subject.id));
    const shortNames = new Set(candidates.map(fqn => fqn.slice(fqn.lastIndexOf('.') + 1)));
    const required = (entry: CatalogueEntry): boolean => {
      if (entry.file === subject.file && (within(subject.range, entry.offset, entry.end) ||
        ((entry.role === 'extend-element-target' || entry.role === 'extend-node-target') &&
          within(subject.enclosingExtend, entry.offset, entry.end)))) return true;
      if (entry.target) return affectsTarget(entry.target);
      if (entry.role === 'import-item' && subject.receiver === 'model') {
        let parent = entry.node.$container;
        while (parent?.$type === 'Imported') parent = parent.$container;
        return typeof parent?.['project'] === 'string' && owners.has(parent['project']) && entry.text === subject.id.split('.')[0];
      }
      if (!['FqnRef', 'StrictFqnRef', 'StrictFqnElementRef'].includes(entry.node.$type ?? '')) return false;
      const segments = referencePath(entry).split('.');
      return (local && shortNames.has(segments[0]!)) ||
        segments.slice(1).some((_, index) => affectsTarget(before.catalogue.resolveAt(entry.place, segments.slice(0, index + 1).join('.'))));
    };
    const replaced = (entry: CatalogueEntry) => isReplacedReference(entry, subject.replaced);
    const offending = changedRequiredReference(before, after, carry, required, replaced);
    if (offending) throw projectReferenceError(project, subject.field, offending.entry, 'cannot be proved to retain its original binding');
  }

  /** Read the edited title from the source that will be published. */
  private editedRelationshipIdentity(
    file: string,
    doc: ParsedDocument,
    relation: ResolvedRelation,
    edits: TextEdit[],
  ): RelationIdentity {
    const text = applyEdits(doc.fullText, withLineEnding(edits, lineEndingOf(doc.fullText)));
    const updated = refusedOn('label', () => this.parseEdited(file, text));
    let workspace = this.workspace;
    if (this.boundProject) {
      const documents = new Map(this.documents).set(file, updated);
      workspace = new WorkspaceIndex([...documents].map(([file, parsed]) => ({ file, ast: parsed.ast })));
      this.buildProjectIndexes(documents, workspace);
    }
    const offsetOf = (node: unknown) => (node as { $cstNode?: { offset: number } }).$cstNode?.offset;
    const currentOffset = offsetOf(relation.node);
    const next = resolveRelations(updated.ast, workspace).find(({ node }) => offsetOf(node) === currentOffset);
    if (!next) throw new InvalidWriteError('label', 'the edited relationship could not be located');
    return workspace.effectiveIdentity(relationIdentity(next));
  }

  /** Other relationships to which extension blocks of this fingerprint apply. */
  private relationshipsAtIdentity(key: string, node: unknown): RelatedConstruct[] {
    const matches: RelatedConstruct[] = [];
    for (const [file, doc] of this.documents) {
      for (const rel of resolveRelations(doc.ast, this.workspace)) {
        if (rel.node === node || !rel.resolved) continue;
        if (relationFingerprint(this.workspace.effectiveIdentity(relationIdentity(rel))) !== key) continue;
        const offset = (rel.node as { $cstNode?: { offset: number } }).$cstNode?.offset ?? 0;
        matches.push({ ...this.position(file, offset), construct: 'relationship' });
      }
    }
    return matches;
  }

  /**
   * Fingerprints of the relationships (with resolved endpoints) of every
   * loaded file, split by `isRemoved`.
   */
  private relationKeys(isRemoved: (rel: ResolvedRelation) => boolean): { removed: Set<string>; remaining: Set<string> } {
    const removed = new Set<string>();
    const remaining = new Set<string>();
    for (const doc of this.documents.values()) {
      for (const rel of resolveRelations(doc.ast, this.workspace)) {
        if (!rel.resolved) continue;
        const key = relationFingerprint(this.workspace.effectiveIdentity(relationIdentity(rel)));
        (isRemoved(rel) ? removed : remaining).add(key);
      }
    }
    return { removed, remaining };
  }

  /**
   * Whether an `extend a -> b { ... }` block (endpoints resolved) is
   * orphaned: it applied to a removed relationship and to no remaining one,
   * or its source or target satisfies `endpointRemoved`.
   */
  private orphanedExtendRelation(
    keys: { removed: Set<string>; remaining: Set<string> },
    endpointRemoved: (fqn: string) => boolean,
  ): (entry: { key: string; block: ExtendRelationBlockRef }) => boolean {
    return ({ key, block }) =>
      endpointRemoved(block.sourceFqn) || endpointRemoved(block.targetFqn) || (keys.removed.has(key) && !keys.remaining.has(key));
  }

  /**
   * Remove, one at a time, every `extend a -> b { ... }` block (endpoints
   * resolved) that applied to a removed relationship and to no remaining
   * one, or whose source or target satisfies `endpointRemoved`.
   */
  private removeOrphanedExtendRelations(
    keys: { removed: Set<string>; remaining: Set<string> },
    endpointRemoved: (fqn: string) => boolean,
  ): void {
    const isOrphaned = this.orphanedExtendRelation(keys, endpointRemoved);
    for (;;) {
      const next = this.workspace.extendRelationBlockList().find(isOrphaned);
      if (!next) return;
      const { file, node } = next.block;
      if (file === undefined || !node.$cstNode) throw new Error('Internal error: extend block without file or position');
      const { offset, end, newText } = buildRemovalEdit(this.document(file).fullText, node.$cstNode.offset, node.$cstNode.end);
      this.applyEdit(file, { offset, end, newText });
    }
  }

  /**
   * The FQN an element reference written into `doc` at `position` links to,
   * as LikeC4 resolves it (see {@link resolveReferenceText}).  Only the loaded
   * files are known: a reference to an element of a file that is not loaded
   * does not resolve and is rejected.
   *
   * @throws {InvalidWriteError} on `field` when the reference does not resolve
   */
  private resolveWritten(
    doc: ParsedDocument,
    filename: string,
    reference: string,
    field: string,
    position: Parameters<typeof resolveReferenceText>[3],
  ): { fqn: string; spelling: string } {
    const resolved = new DocumentReferenceResolver(doc.ast, this.workspace).resolveInput(reference, position);
    if (resolved === undefined) {
      throw new InvalidWriteError(
        field,
        `'${reference}' does not resolve to an element of the loaded files when written into '${filename}' ` +
          `(LikeC4 would report: Could not resolve reference)`,
      );
    }
    return resolved;
  }

  /**
   * The reference policy of removing element `fqn` (FR-001; lc4m-15.30
   * US-1): classifies every reference into the subtree — and, under the
   * removal closure, into the instances deployed from it — as owned,
   * cascadable or blocking, adds the names of the subtree found at
   * unmodelled places and in unrecovered text (affected mode, D92), and
   * rejects or plans the cascade.
   *
   * @throws {ReferencedRemovalError} on `fqn` when a reference is left that
   *   the mode does not remove, or when the cascade would empty a view (D77)
   * @throws {InvalidWriteError} on `fqn` for a `par` block the cascade would
   *   leave with only discarded statements (D40)
   */
  private elementRemovalPolicy(
    fqn: string,
    elementFile: string,
    cascade: boolean,
  ): {
    plan: CascadePlan | undefined;
    cascaded: CascadedReference[];
    /** The instances of the closure and the deployment relationships that go with them */
    closure: Array<{ file: string | undefined; node: object }>;
    deploymentRelationships: NonNullable<RemoveElementResult['removedDeploymentRelationships']>;
  } {
    const catalogue = this.referenceCatalogue();
    const insideElement = (entry: CatalogueEntry): boolean =>
      this.removedRanges(fqn, elementFile, entry.file).some((range) => entry.offset >= range.offset && entry.end <= range.end);

    const instanceIds = new Map<object, string>();
    for (const id of this.deployments.ids()) {
      for (const declaration of this.deployments.declarations(id)) {
        if (declaration.type === 'instance') instanceIds.set(declaration.node, id);
      }
    }

    // Every non-owned reference, with whether a cascade removes it.
    const listed = new Map<CatalogueEntry, boolean>();
    const instances: string[] = [];
    for (const entry of catalogue.intoElement(fqn)) {
      if (insideElement(entry)) continue;
      if (this.boundProject && !this.editableFiles!.has(entry.file)) {
        throw projectReferenceError(this.boundProject.id, 'fqn', entry);
      }
      switch (entry.role) {
        case 'relationship-endpoint':
        case 'extend-element-target':
        case 'extend-relationship-endpoint':
          continue; // owned (D57)
        case 'instance-of': {
          const id = instanceIds.get((entry.node.$container?.$container ?? {}) as object);
          if (id === undefined) throw new Error(`Internal error: the instance of the instanceOf '${entry.text}' in '${entry.file}' has no id`);
          if (!instances.includes(id)) instances.push(id);
          listed.set(entry, true);
          break;
        }
        case 'deployment-relationship-endpoint':
          listed.set(entry, true);
          break;
        default:
          listed.set(entry, isCascadableStatement(entry));
      }
    }
    // The removal closure: what refers to the instances that go with the subtree.
    const instanceDeclarations = new Set(instances.flatMap((id) => this.deployments.declarations(id).map((d) => d.node)));
    for (const id of instances) {
      for (const entry of catalogue.intoDeployment(id)) {
        if (listed.has(entry) || isInsideAny(entry.node, instanceDeclarations)) continue;
        if (entry.role === 'deployment-relationship-endpoint') continue; // owned by the instance (D57)
        listed.set(entry, isCascadableStatement(entry));
      }
    }
    // A view `of` blocks; the views extending that view are named with it (D113).
    for (const [entry] of listed) {
      if (entry.role !== 'view-of' || entry.view?.id === undefined) continue;
      for (const extension of extendsChain(catalogue, entry.view.id)) if (!listed.has(extension)) listed.set(extension, false);
    }

    // Names of the subtree at unmodelled places and in unrecovered text (affected mode, D92).
    const names = new Set([...this.subtreeFqns(fqn), ...instances].map((name) => name.slice(name.lastIndexOf('.') + 1)));
    const owned = (file: string, offset: number, end: number): boolean =>
      this.removedRanges(fqn, elementFile, file).some((range) => within(range, offset, end)) ||
      instances.some((id) => this.deployments.declarations(id).some((d) => d.file === file && within((d.node as { $cstNode?: TextRange }).$cstNode, offset, end)));
    const { plan, cascaded } = this.settleRemoval(listed, names, { field: 'fqn', subject: `'${fqn}'`, cascade, instanceIds, owned });
    if (!plan) return { plan: undefined, cascaded: [], closure: [], deploymentRelationships: [] };

    const closure: Array<{ file: string | undefined; node: object }> = instances.flatMap((id) =>
      this.deployments.declarations(id).map((d) => ({ file: d.file, node: d.node })),
    );
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    const removedRelations = new Set<string>();
    for (const relation of this.deployments.relations()) {
      // Inside an instance of the closure (removed with it) or with an endpoint in the closure.
      const inside = instances.some((id) => isNestedInSubtree(relation.frames, id));
      if (!inside && !this.closureRelation(relation, fqn, instances, resolver)) continue;
      closure.push({ file: relation.file, node: relation.node });
      const cst = (relation.node as { $cstNode?: { offset: number } }).$cstNode;
      if (cst) removedRelations.add(`${relation.file ?? ''}:${cst.offset}`);
    }
    const deploymentRelationships = this.listDeploymentRelationships()
      .filter((r) => removedRelations.has(`${r.file ?? ''}:${r.sourceRange.offset}`))
      .map(({ source, target, title }) => ({ source, target, ...(title !== undefined && { title }) }));
    return { plan, cascaded, closure, deploymentRelationships };
  }

  /**
   * Write a removal as one group of edits per file (lc4m-15.30: a write
   * edits each file once): the constructs `parts` and the whole constructs
   * of the cascade `plan` are deleted together — ranges inside another are
   * dropped and neighbours on one line joined (see
   * {@link removalEditsForRanges}) — with the plan's edits inside the
   * constructs that stay.  All positions are those of the current
   * generation.
   */
  private applyRemovalGroups(
    parts: ReadonlyArray<{ file: string | undefined; node: object }>,
    plan: CascadePlan | undefined,
    field: string,
  ): void {
    const ranges = new Map<string, Array<{ offset: number; end: number }>>();
    for (const { file, node } of parts) {
      const cst = (node as { $cstNode?: { offset: number; end: number } }).$cstNode;
      if (file === undefined || !cst) throw new Error('Internal error: a removed construct without file or position');
      ranges.set(file, [...(ranges.get(file) ?? []), { offset: cst.offset, end: cst.end }]);
    }
    for (const [file, list] of plan?.ranges ?? []) ranges.set(file, [...(ranges.get(file) ?? []), ...list]);
    const groups = new Map<string, TextEdit[]>();
    for (const file of new Set([...ranges.keys(), ...(plan?.partial.keys() ?? [])])) {
      const whole = ranges.get(file) ?? [];
      const inside = (edit: TextEdit): boolean => whole.some((range) => edit.offset >= range.offset && edit.end <= range.end);
      groups.set(file, [...removalEditsForRanges(this.document(file).fullText, whole), ...(plan?.partial.get(file) ?? []).filter((edit) => !inside(edit))]);
    }
    this.applyEditGroups(groups, field);
  }

  /**
   * The common end of a removal's reference policy: add the names `names`
   * of what is removed found at unmodelled places and in unrecovered text
   * (affected mode, D92; never cascadable) to the references `listed` (each
   * with whether a cascade removes it), reject the removal when one is left
   * that the mode does not remove, and plan the cascade.
   *
   * @returns Without `cascade`, no plan (nothing was listed); with it, the
   *   plan and the references it removes in LikeC4's document order
   * @throws {ReferencedRemovalError} on `options.field` listing every
   *   reference, when a reference is left that the mode does not remove or
   *   the cascade would empty a view (D77)
   */
  private settleRemoval(
    listed: ReadonlyMap<CatalogueEntry, boolean>,
    names: ReadonlySet<string>,
    options: {
      field: string;
      subject: string;
      cascade: boolean;
      instanceIds: ReadonlyMap<object, string>;
      /** The class of `names` in the inventory (default: element, which deployment ids share) */
      nameClass?: UnmodelledNameClass;
      /** Plans the cascade of the cascadable entries (default: their view statements, {@link planCascade}) */
      plan?: (entries: CatalogueEntry[]) => CascadePlan;
      /**
       * Whether the text `[offset, end)` of `file` goes with what is removed
       * (D43, D57): a name of the inventory wholly inside it is no reference
       * that survives the removal
       */
      owned?: (file: string, offset: number, end: number) => boolean;
    },
  ): { plan: CascadePlan | undefined; cascaded: CascadedReference[] } {
    const { field, subject, cascade } = options;
    this.unmodelled ??= unmodelledInventory([...this.documents].map(([file, parsed]) => ({ file, parsed })), this.views, this.boundProject !== undefined);
    const at = new Set([...listed.keys()].map((entry) => `${entry.file}:${entry.offset}`));
    const hits = affectedNameHits(this.unmodelled, names, options.nameClass ?? 'element').filter((hit) => {
      const first = hit.segments[0]!;
      const last = hit.segments[hit.segments.length - 1]!;
      if (at.has(`${hit.file}:${first.offset}`)) return false;
      return !options.owned?.(hit.file, first.offset, last.offset + last.name.length);
    });

    const documentOrder = new Map(this.referenceCatalogue().documents.map(({ file }, i) => [file, i]));
    const references = [
      ...[...listed].map(([entry, cascadable]) => ({ offset: entry.offset, reference: this.removalReference(entry, cascadable) })),
      ...hits.map((hit) => ({ offset: hit.segments[0]!.offset, reference: this.unmodelledReference(hit) })),
    ]
      .sort((a, b) => (documentOrder.get(a.reference.file) ?? 0) - (documentOrder.get(b.reference.file) ?? 0) || a.offset - b.offset)
      .map(({ reference }) => reference);
    const texts = new Map(
      [...listed].map(([entry]) => [`${entry.file}:${entry.line}:${this.position(entry.file, entry.offset).column}`, describeEntry(entry, options.instanceIds)]),
    );
    const describeAll = (list: readonly RemovalReference[]): string =>
      list
        .map(
          (ref) =>
            `${texts.get(`${ref.file}:${ref.line}:${ref.column}`) ?? `the name in ${ref.role === 'unrecovered' ? 'unparsed text' : `a ${ref.role} place`}`} at ${ref.file}:${ref.line}:${ref.column}`,
        )
        .join('; ');

    const blocking = references.filter((ref) => !ref.cascadable);
    if (references.length > 0 && (!cascade || blocking.length > 0)) {
      const cascadable = references.filter((ref) => ref.cascadable);
      throw new ReferencedRemovalError(
        field,
        cascade
          ? `${subject} cannot be removed even with cascade: blocking — ${describeAll(blocking)}` +
              (cascadable.length > 0 ? `; cascade would remove — ${describeAll(cascadable)}` : '')
          : `${subject} cannot be removed while references to it or what it holds remain (cascade removes those marked cascadable): ${describeAll(references)}`,
        references,
      );
    }
    if (!cascade) return { plan: undefined, cascaded: [] };

    const cascadable = [...listed].filter(([, removable]) => removable).map(([entry]) => entry);
    const plan = options.plan
      ? options.plan(cascadable)
      : planCascade(cascadable.filter(isCascadableStatement), this.viewResolver(), field);
    const viewNames = (views: readonly ViewDeclaration[]): string => views.map((view) => `'${view.id ?? 'unnamed view'}'`).join(', ');
    if (plan.emptied.length > 0) {
      throw new ReferencedRemovalError(
        field,
        `${subject} cannot be removed with cascade: views ${viewNames(plan.emptied)} would lose their last content-producing statement (LikeC4 would show other content): ${describeAll(references)}`,
        references,
      );
    }
    if (plan.emptiedDefinitions.length > 0) {
      const definitions = plan.emptiedDefinitions.map((node) => `'${globalDefinitionName(node)}'`).join(', ');
      throw new ReferencedRemovalError(
        field,
        `${subject} cannot be removed with cascade: global definitions ${definitions} would be left empty, which LikeC4 drops silently (and ignores the references to them): ${describeAll(references)}`,
        references,
      );
    }
    if (plan.stranded.length > 0) {
      throw new ReferencedRemovalError(
        field,
        `${subject} cannot be removed with cascade: a flow in ${viewNames(plan.stranded)} would lose contribution while retaining written contents: ${describeAll(references)}`,
        references,
      );
    }
    const cascaded = references
      .filter((ref) => ref.cascadable)
      .map(({ file, line, column, role }) => ({ file, line, column, role: role as CatalogueRole }));
    return { plan, cascaded };
  }

  /**
   * Whether the deployment relationship `relation` goes with the removal
   * closure of element `fqn`: an endpoint is in one of the instances `ids`
   * (and the relationship is not declared inside one), or steps through an
   * instance into the subtree of `fqn`.
   */
  private closureRelation(relation: DeploymentRelationRef, fqn: string, ids: readonly string[], resolver: DeploymentResolver): boolean {
    if (ids.some((id) => isNestedInSubtree(relation.frames, id))) return false;
    if (ids.some((id) => relationEndpointInSubtree(resolver, relation, id))) return true;
    return (['source', 'target'] as const).some((role) => {
      const ref = relation.node[role] as Parameters<DeploymentResolver['resolveReference']>[0] | undefined;
      const target = ref && resolver.resolveReference(ref);
      return target !== undefined && 'deployment' in target && target.element !== undefined && isSameOrDescendant(target.element, fqn);
    });
  }

  /** The FQNs of element `fqn` and every element below it, `extend` children included. */
  private subtreeFqns(fqn: string): string[] {
    return [fqn, ...this.workspace.children(fqn).flatMap((child) => this.subtreeFqns(child))];
  }

  /** The {@link RemovalReference} of catalogue entry `entry`. */
  private removalReference(entry: CatalogueEntry, cascadable: boolean, views = this.views): RemovalReference {
    const block = entry.role === 'global-reference' && entry.view === undefined ? this.viewsBlockAt(entry.file, entry.offset, views) : undefined;
    const definition = enclosingGlobal(entry.node);
    return {
      ...this.position(entry.file, entry.offset),
      role: entry.role,
      cascadable,
      ...(entry.view?.id !== undefined && { view: entry.view.id }),
      ...(block && { viewsBlock: block }),
      ...(definition && { global: definition }),
    };
  }

  /** `{ global }` with the definition whose text in `file` holds `offset` (D184); empty outside `global { }`. */
  private globalAt(file: string, offset: number, globals = this.globals): { global?: { type: GlobalType; name: string } } {
    const definition = globals.definitions().find((d) => {
      const cst = d.node.$cstNode;
      return d.file === file && cst !== undefined && cst.offset <= offset && offset < cst.end;
    });
    return definition ? { global: { type: definition.type, name: definition.name } } : {};
  }

  /** The address `{ file, index }` of the `views` block of `file` whose text holds `offset`; undefined outside one. */
  private viewsBlockAt(file: string, offset: number, views = this.views): { file: string; index: number } | undefined {
    const blocks = views.blocks().filter((block) => block.file === file);
    const index = blocks.findIndex((block) => {
      const cst = block.node.$cstNode;
      return cst !== undefined && cst.offset <= offset && offset < cst.end;
    });
    return index === -1 ? undefined : { file, index };
  }

  /**
   * The {@link RemovalReference} of a name at an unmodelled place or in
   * unrecovered text: never cascadable, with the view whose declaration
   * text holds it.
   */
  private unmodelledReference(name: UnmodelledName): RemovalReference {
    const offset = name.segments[0]!.offset;
    return {
      ...this.position(name.file, offset),
      role: name.place,
      cascadable: false,
      ...this.viewAt(name.file, offset),
    };
  }

  /** `{ view }` with the id of the named view whose declaration holds `offset` of `file`; empty outside named views. */
  private viewAt(file: string, offset: number, views = this.views): { view?: string } {
    const view = views.declarations().find((declaration) => {
      const cst = declaration.node.$cstNode;
      return declaration.file === file && cst !== undefined && cst.offset <= offset && offset < cst.end;
    });
    return view?.id !== undefined ? { view: view.id } : {};
  }

  /** The 1-based line and column of `offset` in the current text of `file`. */
  private position(file: string, offset: number): { file: string; line: number; column: number } {
    const text = this.providerDocuments.get(file)?.fullText ?? this.document(file).fullText;
    let line = 1;
    let lineStart = 0;
    for (let i = 0; i < offset && i < text.length; i++) {
      if (text.charCodeAt(i) === 10) {
        line++;
        lineStart = i + 1;
      }
    }
    return { file, line, column: offset - lineStart + 1 };
  }

  /**
   * The reference snapshot of the loaded files (see {@link takeReferenceSnapshot}):
   * every reference kind of the catalogue, whatever the write (US-4, INV-3).
   *
   * @param removed - AST nodes the coming write deletes
   */
  private referenceSnapshot(removed?: ReadonlySet<object>): ReferenceSnapshot {
    return takeReferenceSnapshot(this.referenceCatalogue(), this.deployments, removed);
  }

  /**
   * Throw when a construct the library does not resolve names `name`, the
   * new name of an addition of class `nameClass`, as a bare identifier or the
   * leading segment of a dotted name (new mode of the unmodelled-name
   * inventory; FR-004, D101, D107): the new declaration would capture that
   * reference, and the library could neither check nor rewrite it.
   *
   * @param field   - The field the error names
   * @param subject - The declaration for the message, e.g. `an element named 'api'`
   * @throws {InvalidWriteError} on `field`
   */
  private rejectCapturedName(name: string, nameClass: UnmodelledNameClass, field: string, subject: string): void {
    this.unmodelled ??= unmodelledInventory([...this.documents].map(([file, parsed]) => ({ file, parsed })), this.views, this.boundProject !== undefined);
    const [hit] = newNameCaptures(this.unmodelled, name, nameClass);
    if (!hit) return;
    throw new InvalidWriteError(
      field,
      `${subject} would capture the reference '${hit.segments.map((segment) => segment.name).join('.')}' at '${hit.file}:${hit.line}', ` +
        `written where the library does not resolve references (a global block, an import, an opaque flow block or unparsed text)`,
    );
  }

  /**
   * Throw when a construct the library does not resolve names one of
   * `names` — the names a rename or move takes away — as an identifier or a
   * segment of a dotted name (affected mode of the unmodelled-name
   * inventory; FR-004, D92): the library could neither check nor rewrite
   * that reference.
   *
   * @param action  - The write for the message, e.g. `renaming 'app.api'`
   * @param classes - The classes of `names` in the inventory (default: element)
   * @throws {InvalidWriteError} on `field`
   */
  private rejectAffectedNames(
    names: ReadonlySet<string>,
    field: string,
    action: string,
    classes: readonly UnmodelledNameClass[] = ['element'],
  ): void {
    this.unmodelled ??= unmodelledInventory([...this.documents].map(([file, parsed]) => ({ file, parsed })), this.views, this.boundProject !== undefined);
    const inventory = this.unmodelled;
    const [hit] = classes.flatMap((nameClass) => affectedNameHits(inventory, names, nameClass));
    if (!hit) return;
    throw new InvalidWriteError(
      field,
      `${action} would leave the reference '${hit.segments.map((segment) => segment.name).join('.')}' at '${hit.file}:${hit.line}' behind, ` +
        `written where the library does not resolve references (a global block, an import, an opaque flow block or unparsed text)`,
    );
  }

  /**
   * Write the declaration edits of a rename or move and rewrite every
   * reference whose target σ changes (FR-010, FR-011), then check that every
   * surviving reference resolves to σ of its old target (INV-3).  The
   * pipeline of lc4m-15.30:
   *  1. on the state before the write: a reference σ changes at a place the
   *     library does not model is rejected (on `fqn`), and so is a
   *     deployment path whose element σ takes out of its instance's
   *     element (FR-010, listed in `related`);
   *  2. the declaration edits, together with the `extend X` targets σ
   *     changes (they decide where the elements declared in the blocks
   *     live);
   *  3. passes over the changed references, each reference paired with its
   *     place in the edited state by the pairing rule and written in the
   *     form of FR-011: first the `of` of element views, which decides the
   *     scope of the view's body; then the other references without a
   *     deployment part, `instanceOf` included; then the deployment
   *     references, whose ids may follow a rewritten `instanceOf` (spike 05);
   *  4. the stability check by the pairing rule.
   * Steps 2 and 3 run on generations held in memory — each step's edits
   * applied to the text of the steps before, parsed and indexed there —
   * and their edits are composed back onto the original text, so every
   * changed file is written once, as one group of edits (D123, D126).
   * Project moves verify the resulting generation before writing. Atomic: on any failure every file is restored and the
   * error rethrown.
   *
   * A move carries the references written in the moved text to another
   * place: each is paired, in source order, with the reference at the same
   * position of the moved declaration in the edited state, which gives its
   * file and frames after the write, and it is written like a reference σ
   * changes.
   *
   * @param declarationEdits - Per file, the edits of the declaration itself
   * @param write            - The field the errors name and the write for the messages
   * @param moved            - For a move: the declaration's range before the write and its file and FQN after it
   * @returns The files whose text changed, in load order.
   */
  private rewriteReferences(
    sigma: Substitution,
    declarationEdits: ReadonlyMap<string, readonly TextEdit[]>,
    write: { field: string; action: string; syntaxField?: string },
    moved?: ElementMovePlan,
  ): string[] {
    const catalogue = this.referenceCatalogue();
    const before = this.referenceSnapshot();
    const authored = moved?.authored;
    const project = this.boundProject?.id ?? 'default';
    const sites = new Map<ReferenceRecord, ReferenceLocation>();
    const instanceElement = (id: string): string | undefined => catalogue.instanceElement(id);
    const changed = before.records.filter((record) => record.entry.target !== undefined && sigma.changes(record.entry.target));

    const withoutImage: RelatedConstruct[] = [];
    for (const { entry } of changed) {
      const target = entry.target!;
      if (this.boundProject && !this.editableFiles!.has(entry.file)) {
        throw projectReferenceError(this.boundProject.id, 'file', entry);
      }
      if (entry.unmodelled) {
        throw new InvalidWriteError(
          'fqn',
          `${write.action} changes the target of the ${entry.description} '${entry.text}' at '${entry.file}:${entry.line}', ` +
            `written where the library does not resolve references (a global block, an import or an opaque flow block)`,
        );
      }
      if ('deployment' in target && target.element !== undefined) {
        const deployed = instanceElement(target.deployment);
        if (deployed === undefined || !isSameOrDescendant(sigma.element(target.element), sigma.element(deployed))) {
          withoutImage.push({ ...this.position(entry.file, entry.offset), construct: 'deployment-path' });
        }
      }
    }
    if (withoutImage.length > 0) {
      throw new InvalidWriteError(
        write.field,
        `${write.action} takes elements out of the instances that deploy them while deployment paths name them through those instances: ` +
          withoutImage.map((path) => `${path.file}:${path.line}:${path.column}`).join(', '),
        withoutImage,
      );
    }

    // The `extend X` targets are strict paths: they are written as σ of X.
    const texts = new Map<ReferenceRecord, string>();
    const edits = new Map<string, TextEdit[]>([...declarationEdits].map(([file, list]) => [file, [...list]]));
    for (const record of changed) {
      if (record.entry.role !== 'extend-element-target' || !('model' in record.entry.target!)) continue;
      const path = sigma.element(record.entry.target.model).split('.');
      const segments = writtenSegments(record.entry.node);
      addEditGroup(
        edits,
        record.file,
        segments.length === path.length
          ? segments.flatMap((segment, i) => (segment.name === path[i] ? [] : [{ offset: segment.offset, end: segment.end, newText: path[i]! }]))
          : [{ offset: record.entry.offset, end: record.entry.end, newText: path.join('.') }],
      );
      texts.set(record, path.join('.'));
      if (authored) sites.set(record, record.entry);
    }
    const carried = new Map<ReferenceRecord, { file: string; frames: readonly string[]; text: string; offset: number }>();
    const originalDeclarations = new Map<ReferenceRecord, ReferenceLocation>();
    const carriedOffset = (record: ReferenceRecord) => carried.get(record)?.offset;
    const stage = (instances: boolean): PairingStage => ({ sigma, declarations: true, instances, texts, moved: carried });

    // The planning generation: the text and parse of every file after the steps so far, and the
    // edits of the original texts that produce them.
    const planned = new Map(this.sources);
    const parsed = new Map(this.documents);
    const composed = new Map<string, TextEdit[]>();
    let movedDeclarations: MovedDeclarations | undefined;
    let generation = { catalogue, snapshot: before };
    const step = (groups: Map<string, TextEdit[]>): void => {
      if (groups.size === 0) return;
      for (const file of groups.keys()) this.requireEditable(file, write.field);
      for (const [file, edits] of groups) {
        const text = planned.get(file)!;
        const written = withLineEnding(edits, lineEndingOf(text));
        const doc = this.parseEdited(file, applyEdits(text, written));
        if (authored) {
          const copies = sourceCopies(text, 0, text.length, written);
          for (const [old, site] of sites) {
            if (site.file !== file) continue;
            const range = carryRewrittenReference(site.range, written, copies);
            if (!range) throw projectReferenceError(project, write.field, old.entry, 'has no identifiable rewritten site');
            sites.set(old, { file, range });
          }
        }
        if (file === moved?.destination && movedDeclarations) {
          const copies = sourceCopies(text, 0, text.length, written);
          for (const pair of movedDeclarations.names.values()) {
            const range = carryReferenceRange(pair.current.range, copies);
            if (!range) throw new Error('Internal error: a reference rewrite replaced a moved declaration name');
            pair.current = { file, range };
          }
          const ordered = orderedTextEdits(written);
          for (const [old, next] of carried) {
            const offset = authored ? sites.get(old)?.range.offset : rewrittenReferenceStart(next.offset, ordered);
            if (offset === undefined) throw projectReferenceError(project, write.field, old.entry);
            next.offset = offset;
          }
        }
        planned.set(file, doc.fullText);
        parsed.set(file, doc);
        composed.set(file, composeEdits(composed.get(file) ?? [], written));
      }
      const workspace = new WorkspaceIndex([...parsed].map(([file, doc]) => ({ file, ast: doc.ast })));
      this.buildProjectIndexes(parsed, workspace);
      generation = planGeneration(parsed, workspace, this.boundProject?.id);
      if (movedDeclarations) {
        const byOffset = new Map(generation.snapshot.records.filter(record => record.file === moved!.destination)
          .map(record => [record.offset, record]));
        for (const [old, next] of carried) {
          const written = byOffset.get(next.offset);
          if (!written || written.role !== old.role) throw projectReferenceError(project, write.field, old.entry);
          next.text = written.text;
          if (texts.has(old)) texts.set(old, written.text);
        }
      }
    };

    const state = this.snapshot();
    try {
      refusedOn(write.syntaxField ?? write.field, () => step(edits));
      if (moved) {
        const declaration = buildFqnIndex(parsed.get(moved.destination)!.ast).get(moved.fqn)?.node.$cstNode;
        if (!declaration) {
          if (authored) throw new InvalidWriteError(write.field, 'the moved declaration could not be identified before publication');
          throw new Error(`Internal error: the moved element '${moved.fqn}' is not found in '${moved.destination}'`);
        }
        const destinationOf = authored && carriedMoveLocations(moved, declaration, authored.carry);
        if (this.boundProject || authored) {
          const destinationSource = state.documents.get(moved.destination)!.fullText;
          const inserted = insertedRanges(destinationSource, composed.get(moved.destination) ?? []);
          if (!inserted.some(range => declaration.offset >= range.offset && declaration.end <= range.end)) {
            if (authored) throw new InvalidWriteError(write.field, 'the staged declaration is outside the move insertion');
            throw new Error('Internal error: the moved declaration was not found in the planned insertion');
          }
          movedDeclarations = pairMovedDeclarationNames(state.documents.get(moved.file)!, moved, parsed.get(moved.destination)!, declaration, destinationOf, write.field);
          const cut = copiedFileRanges(state.documents.get(moved.file)!.fullText, composed.get(moved.file) ?? []);
          if ([...movedDeclarations.names.values()].some(({ original }) => carryReferenceRange(original, cut))) {
            throw new Error('Internal error: the move plan retained a declaration name at the source');
          }
        }
        const inside = (records: readonly ReferenceRecord[], file: string, range: TextRange): ReferenceRecord[] =>
          records
            .filter((record) => record.file === file && record.offset !== undefined && record.offset >= range.offset && record.offset < range.end)
            .sort((a, b) => a.offset! - b.offset!);
        const olds = inside(before.records, moved.file, moved);
        const news = inside(generation.snapshot.records, moved.destination, declaration);
        if (olds.length !== news.length) {
          if (authored) throw new InvalidWriteError(write.field, 'the moved declaration does not carry the same authored reference sites');
          throw new Error(`Internal error: the moved text of '${moved.fqn}' holds ${news.length} references instead of ${olds.length}`);
        }
        const bySite = destinationOf && new Map<string, ReferenceRecord[]>();
        if (bySite) {
          for (const next of news) {
            const key = referenceSiteKey(next.entry);
            const records = bySite.get(key);
            if (records) records.push(next);
            else bySite.set(key, [next]);
          }
        }
        olds.forEach((old, i) => {
          let next = news[i]!;
          if (destinationOf && bySite) {
            const destination = destinationOf(old.entry.range);
            const matches = destination && bySite.get(referenceSiteKey(destination))?.filter(site => site.entry.role === old.entry.role);
            if (!destination || !matches || matches.length !== 1) {
              throw projectReferenceError(project, write.field, old.entry, 'has no identifiable site in the moved declaration');
            }
            next = matches[0]!;
            sites.set(old, destination);
          }
          carried.set(old, { file: next.file, frames: next.frames, text: next.text, offset: next.entry.offset });
          if (!this.boundProject || !old.entry.target) return;
          const source = old.entry.declaration ?? catalogue.declarationAt(old.entry.place, old.text, old.entry.target);
          if (!source) throw projectReferenceError(this.boundProject.id, write.field, old.entry, 'has no identifiable original declaration');
          originalDeclarations.set(old, source);
        });
      }
      const currentCopyLocations = () => carryLocations(new Map([...composed].map(([file, edits]) =>
        [file, copiedFileRanges(state.sources.get(file)!, edits)])));
      const passOf = (entry: CatalogueEntry): 'view-of' | 'model' | 'deployment' =>
        'deployment' in entry.target! ? 'deployment' : entry.role === 'view-of' ? 'view-of' : 'model';
      for (const pass of ['view-of', 'model', 'deployment'] as const) {
        const current = generation.catalogue;
        const pairs = pairReferenceSnapshots(before, generation.snapshot, new Map(), {
          expectedPrefix: (record) => expectedPrefix(record, stage(pass === 'deployment')),
          ...(movedDeclarations && { carriedOffset }),
        });
        const carryDeclaration = movedDeclarations && carryMovedDeclarations(currentCopyLocations(), movedDeclarations);
        const passEdits = new Map<string, TextEdit[]>();
        for (const [old, now] of pairs) {
          const target = old.entry.target;
          if (target === undefined || (!sigma.changes(target) && !carried.has(old)) || texts.has(old) || passOf(old.entry) !== pass) continue;
          const original = originalDeclarations.get(old);
          const form = writtenForm(old.entry, catalogue, now.entry, current, sigma, (t) => fullText(t, sigma, instanceElement),
            original && (candidate => sameReferenceLocation(original, candidate, carryDeclaration!)), authored !== undefined);
          if (!form) {
            if (original) throw projectReferenceError(this.boundProject!.id, old.entry.importBinding ? write.syntaxField ?? write.field : write.field, old.entry);
            throw new InvalidWriteError(
              write.field,
              `${write.action}: the ${old.role} '${old.text}' at '${old.file}:${old.entry.line}' cannot be rewritten — ` +
                `neither its text, nor its text with the renamed segments, nor the full name of its new target resolves to that target there`,
            );
          }
          texts.set(old, form.text);
          if (authored && form.edits.length > 0) sites.set(old, now.entry);
          addEditGroup(passEdits, now.file, form.edits);
        }
        refusedOn(write.syntaxField ?? write.field, () => step(passEdits));
      }
      const carry = this.boundProject && currentCopyLocations();
      const exact = carry && carryMovedDeclarations(carry, movedDeclarations);
      const verify: VerifyReferenceGeneration = (next, nextCatalogue) => {
        const [change] = compareReferenceSnapshots(before, next, new Map(), {
          expectedPrefix: (record) => expectedPrefix(record, stage(true)),
          expectedTarget: (record) => sigma.key(record.target!.key),
          ...(movedDeclarations && { carriedOffset }),
          ...(carry && { sameBinding: (old, current) => {
            if (!sameReferenceLocation(old.entry.importBinding, current.entry.importBinding, carry)) return false;
            const original = originalDeclarations.get(old);
            if (!original) return true;
            const candidate = current.entry.declaration ?? nextCatalogue.declarationAt(current.entry.place, current.text, current.entry.target!);
            return sameReferenceLocation(original, candidate, exact!);
          } }),
        });
        if (!change) return;
        if (this.boundProject) throw projectReferenceError(this.boundProject.id, write.field, change.original);
        if (change.before === undefined) throw newlyResolvedReferenceError(write.field, write.action, change);
        throw new InvalidWriteError(
          write.field,
          `${write.action} changes what an existing reference links to: the ${change.role} '${change.text}' in '${change.file}' ` +
            `links to ${change.before.display} and would ${
              change.after === undefined
                ? 'no longer resolve (LikeC4 would report: Could not resolve reference)'
                : `link to ${change.after.display} instead`
            }`,
        );
      };
      // One group of edits per changed file, written once.
      const authoredCheck: AuthoredReferenceCheck | undefined = authored && {
        sites: new Map([...sites].map(([old, site]) => [referenceSiteKey(old.entry), site])),
        substitute: sigma,
      };
      const verifyStaged = authored ? authored.verify : this.boundProject ? verify : undefined;
      const changedFiles = refusedOn(write.syntaxField ?? write.field, () => this.applyEditGroups(composed, write.field, movedDeclarations, verifyStaged, undefined, authoredCheck));
      if (!this.boundProject && !authored) verify(this.referenceSnapshot(), this.referenceCatalogue(), this.documents, this.workspace, this.deployments);
      return changedFiles;
    } catch (err) {
      this.restore(state);
      throw err;
    }
  }

  /**
   * Parse `text`, the planned text of `file`, refusing it as
   * {@link applyEditsToFile} refuses an edit: parse errors or unbalanced
   * braces.
   *
   * @throws {EditRefusedError}
   */
  private parseEdited(file: string, text: string): ParsedDocument {
    const doc = this.parser.parse(text);
    this.checkEditedDocument(file, text, doc);
    return doc;
  }

  private checkEditedDocument(file: string, text: string, doc: ParsedDocument): void {
    if (doc.errors.length > 0) {
      const details = doc.errors.map((e) => `  ${file}:${e.line}:${e.column}: ${e.message}`).join('\n');
      throw new EditRefusedError(`Edit produced parse errors in '${file}':\n${details}`);
    }
    const balanceError = checkBraceBalance(text);
    if (balanceError !== null) throw new EditRefusedError(`Edit produced structural errors in '${file}': ${balanceError}`);
  }

  /** The reference catalogue of the current indices, built on first use. */
  private referenceCatalogue(): ReferenceCatalogue {
    this.catalogue ??= buildReferenceCatalogue(this.workspace, this.deployments, this.views, this.boundProject?.id);
    return this.catalogue;
  }

  /**
   * Throw when declaring element `fqn` (or deployment node `fqn`) changed
   * what an existing reference links to: a reference that resolved before
   * (`before`, taken before the declaration was written) now resolves to
   * another target or not at all.  A new name can do that by taking a unique descendant's name out of scope
   * (`api` resolving to `app.api` becomes ambiguous once `other.api` exists)
   * or by shadowing it — in the logical model, in `instanceOf` targets, in
   * deployment relationship endpoints that step into an instance's element
   * and in the rules of deployment views.  References that did not resolve
   * before are not considered: they are not changed by the call.
   *
   * A removal is checked the same way, with `before` taken over the
   * surviving references only (see {@link referenceSnapshot}): removing a
   * name can make a surviving reference resolve to another target.
   *
   * @param inserted - Per file, the text ranges the write inserted
   * @param write    - The field the error names and the verb of the message
   * @throws {InvalidWriteError} on `write.field` (`name` by default)
   */
  private rejectChangedReferences(
    before: ReferenceSnapshot,
    inserted: ReadonlyMap<string, readonly TextRange[]>,
    fqn: string,
    write: { field: string; action: string } = { field: 'name', action: 'declaring' },
    pairing?: PairingOptions,
  ): void {
    const [change] = compareReferenceSnapshots(before, this.referenceSnapshot(), inserted, pairing);
    if (!change) return;
    throw this.referenceChangeError(change, fqn, write);
  }

  /**
   * The refusal of a write that changed what the surviving reference of
   * `change` links to — or, for a reference that did not resolve before,
   * that made it resolve; in a workspace binding the error of a project
   * reference (see {@link projectReferenceError}).
   *
   * @param subject - The name the write is about, quoted in the message
   */
  private referenceChangeError(change: ReferenceChange, subject: string, write: { field: string; action: string }): InvalidWriteError {
    if (this.boundProject) return projectReferenceError(this.boundProject.id, write.field, change.original);
    if (change.before === undefined) return newlyResolvedReferenceError(write.field, `${write.action} '${subject}'`, change);
    return new InvalidWriteError(
      write.field,
      `${write.action} '${subject}' changes what an existing reference links to: the ${change.role} '${change.text}' in '${change.file}' ` +
        `links to ${change.before.display} and would ${
          change.after === undefined
            ? 'no longer resolve (LikeC4 would report: Could not resolve reference)'
            : `link to ${change.after.display} instead`
        }`,
    );
  }

  /**
   * The strict reference check of a block removal or a palette write (ИНВ-4),
   * a `verify` of {@link applyEditGroups}: every surviving reference of the
   * snapshot taken now, without the references in `removed`, keeps its target
   * in the staged sources, and none that did not resolve starts resolving.  In
   * a workspace binding the references of the other projects are compared the
   * same way before reporting all affected sites together.
   *
   * @param write   - The field the refusal names, the verb and the subject of its message
   * @param removed - AST nodes the write deletes
   */
  private strictReferenceCheck(write: { field: string; action: string; subject: string }, removed?: ReadonlySet<object>): VerifyReferenceGeneration {
    const before = this.referenceSnapshot(removed);
    return {
      ...write,
      compare: next => compareReferenceSnapshots(before, next, new Map(), { newlyResolved: true }),
    };
  }

  /**
   * Remove the deployment node or instance `id` (its declaration
   * `declaration`) with what is declared in it, the deployment relationships
   * whose endpoint resolves into it and — with `options.extendBlocks` — the
   * `extend <node>` blocks of its subtree (see {@link removeDeploymentNode},
   * {@link removeDeploymentInstance}).  Atomic.
   *
   * @param options.scope - What deployment view references are checked for, for the message
   */
  private removeDeploymentSubtree(
    id: string,
    declaration: { node: object },
    options: { extendBlocks: boolean; cascade: boolean },
  ): RemoveDeploymentNodeResult {
    const { plan, cascaded } = this.deploymentRemovalPolicy(id, declaration.node, options);
    const result = this.removeDeploymentPart({
      roots: [id],
      extendBlocks: options.extendBlocks,
      construct: declaration.node,
      inside: (relation) => isNestedInSubtree(relation.frames, id),
      locate: () => {
        const [current] = this.deployments.declarations(id);
        if (!current) throw new Error(`Internal error: the declaration of '${id}' is gone before its removal`);
        return current;
      },
      field: 'id',
      subject: id,
      cascade: plan,
    });
    return options.cascade ? { ...result, cascaded } : result;
  }

  /**
   * The reference policy of removing deployment node or instance `id`
   * (declared by `construct`; FR-001, lc4m-15.30 US-1): deployment
   * relationships with an endpoint in the subtree and — with
   * `options.extendBlocks` — the `extend <node>` blocks of the subtree are
   * owned (D57); deployment-view items and style targets are cascadable;
   * references at unmodelled places, and the ids of the subtree written
   * there or in unrecovered text (affected mode, D92), block in both modes.
   *
   * @throws {ReferencedRemovalError} on `id` (see {@link settleRemoval})
   */
  private deploymentRemovalPolicy(
    id: string,
    construct: object,
    options: { extendBlocks: boolean; cascade: boolean },
  ): { plan: CascadePlan | undefined; cascaded: CascadedReference[] } {
    const subtree = this.deploymentSubtree(id);
    const removed = new Set<object>([construct]);
    if (options.extendBlocks) {
      for (const extend of this.deployments.allExtendBlocks()) {
        if (subtree.some((member) => member === extend.target)) removed.add(extend.node);
      }
    }
    const instanceIds = new Map<object, string>();
    for (const member of this.deployments.ids()) {
      for (const declaration of this.deployments.declarations(member)) {
        if (declaration.type === 'instance') instanceIds.set(declaration.node, member);
      }
    }
    const listed = new Map<CatalogueEntry, boolean>();
    for (const entry of this.referenceCatalogue().intoDeployment(id)) {
      if (isInsideAny(entry.node, removed)) continue;
      if (entry.role === 'deployment-relationship-endpoint' || entry.role === 'extend-node-target') continue; // owned (D57)
      listed.set(entry, isCascadableStatement(entry));
    }
    const names = new Set(subtree.map((member) => member.slice(member.lastIndexOf('.') + 1)));
    // What goes with the construct, by file: its declaration and the removed extend blocks.
    const ownedRanges = [
      ...this.deployments.declarations(id).filter((d) => d.node === construct),
      ...(options.extendBlocks ? this.deployments.allExtendBlocks().filter((extend) => removed.has(extend.node)) : []),
    ].map((part) => ({ file: part.file, range: (part.node as { $cstNode?: TextRange }).$cstNode }));
    const owned = (file: string, offset: number, end: number): boolean =>
      ownedRanges.some((part) => part.file === file && within(part.range, offset, end));
    return this.settleRemoval(listed, names, { field: 'id', subject: `'${id}'`, cascade: options.cascade, instanceIds, owned });
  }

  /** The deployment id `id` and the ids below it. */
  private deploymentSubtree(id: string): string[] {
    return [id, ...this.deployments.children(id).flatMap((child) => this.deploymentSubtree(child))];
  }

  /**
   * Remove one deployment construct — a declaration or an `extend <node>`
   * block — with what is declared in it, together with:
   *  - the deployment relationships outside it whose endpoint resolves into
   *    the subtree of one of `part.roots` (the ids declared in it);
   *  - with `part.extendBlocks`, the `extend <node>` blocks that target such
   *    a subtree.
   *
   * Rejected on `part.field` while a deployment view refers into one of
   * those subtrees, and when the removal would change what a surviving
   * reference links to.  Atomic.
   *
   * @param part.construct - The construct's AST node in the current index
   * @param part.inside    - True for a relationship that goes with the construct
   *                         (declared in it), evaluated against the current index
   * @param part.locate    - The construct in the current index (it is removed last,
   *                         after the other removals reparsed its file)
   * @param part.subject   - What is removed, for the message of a re-targeted reference
   */
  private removeDeploymentPart(part: {
    roots: readonly string[];
    extendBlocks: boolean;
    construct: object;
    inside: (relation: DeploymentRelationRef) => boolean;
    locate: () => { file?: string; node: object };
    field: string;
    subject: string;
    /** Rejects a part deployment views refer into, listing the references (when the policy is not applied) */
    viewMessage?: (references: string[]) => string;
    /**
     * The planned cascade of the reference policy, written with the removal;
     * undefined when nothing is cascaded.  Without `viewMessage` the removal
     * is written as one group of edits per file.
     */
    cascade?: CascadePlan;
  }): RemoveDeploymentNodeResult {
    const { roots } = part;
    const resolver = new DeploymentResolver(this.deployments, this.workspace);
    if (part.viewMessage) {
      const viewReferences = roots.flatMap((root) => viewReferencesIntoSubtree(this.deployments, resolver, root));
      // References inside `global { }` that resolve into what the part declares (D184, D194: the same rejection).
      for (const entry of this.referenceCatalogue().entries()) {
        const definition = enclosingGlobal(entry.node);
        const target = entry.target;
        if (!definition || target === undefined || !('deployment' in target) || !roots.some((root) => isInSubtree(target.deployment, root))) continue;
        viewReferences.push(`'${entry.text}' in global ${GLOBAL_TYPE_NAMES[definition.type]} '${definition.name}' ('${entry.file}')`);
      }
      if (viewReferences.length > 0) throw new InvalidWriteError(part.field, part.viewMessage(viewReferences));
    }

    const targetsSubtree = (target: string): boolean => roots.some((root) => isInSubtree(target, root));
    const cascades = (relation: DeploymentRelationRef, current: DeploymentResolver): boolean =>
      !part.inside(relation) && roots.some((root) => relationEndpointInSubtree(current, relation, root));

    // What disappears: the construct, the extend blocks of the subtrees and
    // the relationships outside them with an endpoint in a subtree (the
    // relationships declared inside go along with their container).
    const removed = new Set<object>([part.construct]);
    // The same constructs with their files, for the one-group write.
    const located = part.locate();
    const parts: Array<{ file: string | undefined; node: object }> = [{ file: located.file, node: located.node }];
    if (part.extendBlocks) {
      for (const extend of this.deployments.allExtendBlocks()) {
        if (!targetsSubtree(extend.target)) continue;
        removed.add(extend.node);
        parts.push({ file: extend.file, node: extend.node });
      }
    }
    const removedRelations = new Set<string>();
    for (const relation of this.deployments.relations()) {
      const nested = part.inside(relation);
      const cascaded = cascades(relation, resolver);
      if (cascaded) {
        removed.add(relation.node);
        parts.push({ file: relation.file, node: relation.node });
      }
      const cst = (relation.node as { $cstNode?: { offset: number } }).$cstNode;
      if ((nested || cascaded) && cst) removedRelations.add(`${relation.file ?? ''}:${cst.offset}`);
    }
    const removedRelationships = this.listDeploymentRelationships()
      .filter((r) => removedRelations.has(`${r.file ?? ''}:${r.sourceRange.offset}`))
      .map(({ source, target, title }) => ({ source, target, ...(title !== undefined && { title }) }));

    for (const node of part.cascade?.removed ?? []) removed.add(node);
    const before = this.referenceSnapshot(removed);
    const snapshot = this.snapshot();
    try {
      refusedOn(part.field, () => {
        if (!part.viewMessage) {
          // The reference policy's path (nodes and instances): every
          // construct and the cascade, planned on this generation, in one
          // group of edits per file.
          this.applyRemovalGroups(parts, part.cascade, part.field);
          return;
        }
        // `extend <node>` blocks: one construct at a time (each removal
        // reparses its file): the relationships outside the construct, the
        // extend blocks, the construct.
        for (;;) {
          const current = new DeploymentResolver(this.deployments, this.workspace);
          const next = this.deployments.relations().find((relation) => cascades(relation, current));
          if (!next) break;
          this.removeDeploymentConstruct(next.file, next.node);
        }
        while (part.extendBlocks) {
          const next = this.deployments.allExtendBlocks().find((extend) => targetsSubtree(extend.target));
          if (!next) break;
          this.removeDeploymentConstruct(next.file, next.node);
        }
        const construct = part.locate();
        this.removeDeploymentConstruct(construct.file, construct.node);
      });
      this.rejectChangedReferences(before, new Map(), part.subject, { field: part.field, action: 'removing' });
    } catch (err) {
      this.restore(snapshot);
      throw err;
    }
    return { removedRelationships };
  }

  /** Remove one deployment construct (a declaration, relationship or extend block) from `file`. */
  private removeDeploymentConstruct(file: string | undefined, node: object): void {
    const cst = (node as { $cstNode?: { offset: number; end: number } }).$cstNode;
    if (file === undefined || !cst) throw new Error('Internal error: a deployment construct without file or position');
    const { offset, end, newText } = buildRemovalEdit(this.document(file).fullText, cst.offset, cst.end);
    this.applyEdit(file, { offset, end, newText });
  }

  /** Resolves the references written in views, over the current indices (built once per rebuild). */
  private viewResolver(): ViewReferenceResolver {
    this.viewReferenceResolver ??= new ViewReferenceResolver(this.workspace, this.deployments, this.views, this.globals);
    return this.viewReferenceResolver;
  }

  /**
   * The address of the unnamed element view a write inserted in `file`: the
   * declaration of the rebuilt index whose node starts in one of the
   * `inserted` ranges (the post-write text of the write's edits), numbered
   * among the unnamed element views of the file after the write.
   */
  private insertedViewAddress(file: string, inserted: readonly TextRange[]): ViewAddress {
    const view = this.views.declarations().find((declaration) => {
      const offset = declaration.node.$cstNode?.offset;
      return declaration.file === file && declaration.occurrence !== undefined && offset !== undefined &&
        inserted.some((range) => offset >= range.offset && offset < range.end);
    });
    if (view?.occurrence === undefined) throw new Error(`Internal error: the new unnamed view is not indexed in '${file}'`);
    return { file, occurrence: view.occurrence };
  }

  /** Ids of the views declared in every loaded file. */
  private viewIds(): Set<string> {
    const ids = new Set<string>();
    for (const doc of this.documents.values()) {
      for (const block of (doc.ast.views ?? []) as Array<{ views?: Array<{ name?: string }> }>) {
        for (const view of block.views ?? []) if (view.name) ids.add(view.name);
      }
    }
    return ids;
  }

  /** Latest parsed document of `filename`. */
  private document(filename: string): ParsedDocument {
    const doc = this.documents.get(filename);
    if (!doc) throw new Error(`Internal error: document for '${filename}' not found in cache`);
    return doc;
  }

  /**
   * Source ranges of `file` that disappear when element `fqn` (declared in
   * `elementFile`) is removed: the element's own declaration and every
   * `extend` block targeting it or one of its descendants.
   */
  private removedRanges(
    fqn: string,
    elementFile: string,
    file: string,
  ): Array<{ offset: number; end: number }> {
    const ranges = findExtendBlocks(this.document(file), fqn).map((b) => b.range);
    if (file === elementFile) {
      const el = this.queries.get(file)?.getElement(fqn);
      if (el) ranges.push({ offset: el.sourceRange.offset, end: el.sourceRange.end });
    }
    return ranges;
  }

  /** Capture the mutable state so that a multi-step operation can roll back. */
  private snapshot(): MutatorSnapshot {
    return { sources: new Map(this.sources), documents: new Map(this.documents), revisions: new Map(this.revisions) };
  }

  /** Restore state captured by {@link snapshot}. */
  private restore(state: MutatorSnapshot): void {
    this.sources = state.sources;
    this.documents = state.documents;
    this.revisions = state.revisions;
    this.rebuildQueries();
  }

  private findFileContaining(fqn: string): string | null {
    for (const [filename, query] of this.queries) {
      if (query.getElement(fqn)) return filename;
    }
    return null;
  }

  /**
   * Return the filename of the FIRST file that contains at least one views block.
   * When multiple files are loaded and each contains a views block, new views are
   * always inserted into this first matching file.
   * Use a single-file setup or pass an explicit target file (future work) when
   * precise file targeting is required.
   */
  private applyEdit(filename: string, edit: TextEdit, field?: string): void {
    this.applyEditsToFile(filename, [edit], field);
  }

  private editableDocuments(): ReadonlyMap<string, ParsedDocument> {
    const editableFiles = this.editableFiles;
    if (!editableFiles) return this.documents;
    return new Map([...this.documents].filter(([file]) => editableFiles.has(file)));
  }

  private requireEditable(file: string, field = 'file'): void {
    if (this.editableFiles && !this.editableFiles.has(file)) {
      throw new InvalidWriteError(field, `'${file}' is outside the editable sources of project '${this.boundProject?.id}'`);
    }
  }

  private applyEditsToFile(filename: string, edits: TextEdit[], field?: string): void {
    if (!this.sources.has(filename)) throw new Error(`No source registered for '${filename}'`);
    this.applyEditGroups(new Map([[filename, edits]]), field);
  }
}

// ---------------------------------------------------------------------------
// Module-level helpers
// ---------------------------------------------------------------------------

interface CarriedStep {
  statement: ViewStepParent;
  path: number[];
  sameParent: boolean;
  field: string;
  branch?: boolean;
  rendered?: ReturnType<ReturnType<typeof stepTransfer>['render']>;
}

function pathIncludingInsertion(previous: readonly number[], inserted: readonly number[]): number[] {
  const path = [...previous];
  const depth = inserted.length - 1;
  if (path.length > depth && inserted.slice(0, depth).every((index, i) => path[i] === index) && path[depth]! >= inserted[depth]!) {
    path[depth] = path[depth]! + 1;
  }
  return path;
}

function parallelRemovalPaths(ledger: readonly ImplicitFlowRemoval[]): number[][] {
  return ledger.filter(({ kind }) => kind === 'par' || kind === 'parallel').map(({ path }) => path);
}

/**
 * An edit the file's parser refuses: the edited text would not parse, or
 * its braces would not balance.  Nothing is written.  The view writes report
 * it as an {@link InvalidWriteError} on the input that addresses the edited
 * text (see {@link refusedOn}); the other writes keep it as a plain `Error`.
 */
class EditRefusedError extends Error {
  readonly code = 'INVALID_EDIT_SYNTAX';
}

/**
 * The selector that finds `view` again after an edit that keeps the order of
 * its file's unnamed views: its id, or its address.
 */
function reselection(view: ViewDeclaration): ViewSelector {
  if (view.id !== undefined) return view.id;
  if (view.file === undefined || view.occurrence === undefined) throw new Error('Internal error: an unnamed view without an address');
  return { file: view.file, occurrence: view.occurrence };
}

/** Run `write`, reporting a refused edit as an {@link InvalidWriteError} on `field`. */
function refusedOn<T>(field: string, write: () => T): T {
  try {
    return write();
  } catch (err) {
    if (err instanceof EditRefusedError) {
      throw new InvalidWriteError(field, `the write was refused because the edited file would not parse — ${err.message}`,
        undefined, { cause: err });
    }
    throw err;
  }
}

/** Mutable state of a {@link LikeC4Mutator}, captured for rollback. */
interface MutatorSnapshot {
  sources: Map<string, string>;
  documents: Map<string, ParsedDocument>;
  revisions: Map<string, number>;
}

/** The exact declaration name tokens transported by the move plan. */
interface MovedDeclarations {
  from: string;
  names: ReadonlyMap<number, { original: TextRange; current: ReferenceLocation }>;
}

type VerifyReferenceGeneration = ((
  snapshot: ReferenceSnapshot, catalogue: ReferenceCatalogue, documents: ReadonlyMap<string, ParsedDocument>, workspace: WorkspaceIndex,
  deployments: DeploymentIndex,
) => void) | StrictReferenceCheck;

interface StrictReferenceCheck {
  field: string;
  action: string;
  subject: string;
  compare(next: ReferenceSnapshot): ReferenceChange[];
}

type StrictReferenceViolation = Pick<ReferenceChange, 'original' | 'before' | 'after'> & { project: string };

function strictReferenceError(
  write: StrictReferenceCheck, selected: string, changes: readonly StrictReferenceViolation[],
): InvalidWriteError {
  const related: RelatedConstruct[] = [];
  const details = changes.map(({ project, original, before, after }) => {
    const { file, range, description, text } = original;
    const line = range.line + 1;
    const column = range.column + 1;
    related.push({ project, file, line, column, range: { ...range }, construct: 'project-reference' });
    const prefix = project === selected ? '' : `[${project}] `;
    const site = `${prefix}${file}:${line}:${column} ${description} '${text}'`;
    if (!before) return `${site} did not resolve and would link to ${after!.display}`;
    if (!after) return `${site} would lose its binding to ${before.display}`;
    if (before.key === after.key) return `${site} would change its physical binding to ${after.display}`;
    return `${site} links to ${before.display} and would link to ${after.display} instead`;
  });
  const effect = changes.every(change => !change.before) ? 'makes an existing reference resolve' : 'changes existing references';
  return new InvalidWriteError(write.field, `${write.action} '${write.subject}' ${effect}:\n${details.join('\n')}`, related);
}

/**
 * The refusal of a write that makes a reference resolve that did not
 * resolve before it (ИНВ-4).
 *
 * @param what - The verb of the write and its subject, as the message starts
 */
function newlyResolvedReferenceError(field: string, what: string, change: ReferenceChange & { before: undefined }): InvalidWriteError {
  return new InvalidWriteError(
    field,
    `${what} makes an existing reference resolve: the ${change.role} '${change.text}' in '${change.file}' did not resolve and would link to ${change.after.display}`,
  );
}

type VerifyProjectEdit = (
  project: string, current: ReadonlyMap<string, ParsedDocument>, prospective: ReadonlyMap<string, ParsedDocument>,
  before: WorkspaceIndex, after: WorkspaceIndex, carry: CarryReferenceLocation,
) => void;

/** A verification of every interpretation of a staged edit, completed before anything is published. */
interface ProjectEditVerification {
  /** Verify one interpretation: each project of a workspace mutator in turn, or the flat `'default'` */
  readonly each: VerifyProjectEdit;
  /** After every interpretation, before the staged documents are published */
  readonly complete: () => void;
  /** Run the write's reference policy in the selected interpretation. */
  readonly selectedComparison?: (
    documents: { current: ReadonlyMap<string, ParsedDocument>; prospective: ReadonlyMap<string, ParsedDocument> },
    before: ProjectReferenceGeneration & { views: ViewIndex },
    after: ProjectReferenceGeneration,
    carry: CarryReferenceLocation,
  ) => void;
}

interface ElementMovePlan extends TextRange {
  file: string;
  destination: string;
  fqn: string;
  authored?: {
    carry: (range: TextRange) => TextRange | undefined;
    verify?: VerifyReferenceGeneration;
  };
}

function carriedMoveLocations(
  moved: ElementMovePlan, inserted: TextRange, carry: NonNullable<ElementMovePlan['authored']>['carry'],
): (range: TextRange) => ReferenceLocation | undefined {
  const root = carry({ offset: moved.offset, end: moved.offset + 1 });
  const shift = root && inserted.offset - root.offset;
  return old => {
    const carried = carry(old);
    if (shift === undefined || !carried) return undefined;
    const range = { offset: carried.offset + shift, end: carried.end + shift };
    return within(inserted, range.offset, range.end) ? { file: moved.destination, range } : undefined;
  };
}

interface AuthoredReferenceCheck {
  /** Exact before/after ranges of references rewritten or moved by the planner. */
  sites?: ReadonlyMap<string, ReferenceLocation>;
  /** References wholly inside authored content the operation deletes. */
  removed?: readonly ReferenceLocation[];
  substitute?: Substitution;
  /** Deleting declarations can resolve earlier ambiguous references to surviving extensions. */
  checksUnresolvedReceivers?: boolean;
  /** Source span of a physically carried deployment declaration. */
  deploymentMove?: ReferenceLocation;
}

interface DeploymentIdentityMove {
  range: TextRange;
  destination: string;
  carry: (range: TextRange) => TextRange | undefined;
}

interface DeploymentIdentityChange {
  edits: Map<string, TextEdit[]>;
  rename?: { range: TextRange; name: string; implicit?: boolean };
  move?: DeploymentIdentityMove;
}

function blockSpecificationNames(block: ViewAstNode): Array<{ type: SpecificationDeclarationType; name: string }> {
  const result: Array<{ type: SpecificationDeclarationType; name: string }> = [];
  for (const [type, property, owner] of [
    ['element', 'elements', 'kind'], ['relationship', 'relationships', 'kind'],
    ['deploymentNode', 'deploymentNodes', 'kind'], ['tag', 'tags', 'tag'], ['color', 'colors', 'name'],
  ] as const) {
    for (const declaration of (block[property] ?? []) as Record<string, { name?: string }>[]) {
      const name = declaration[owner]?.name;
      if (name) result.push({ type, name });
    }
  }
  return result;
}

function referenceSiteKey({ file, range }: ReferenceLocation): string {
  return JSON.stringify([file, range.offset, range.end]);
}

function deploymentDeclarationSite(declaration: DeploymentDeclaration): ReferenceLocation | undefined {
  const name = GrammarUtils.findNodeForProperty(declaration.node.$cstNode as CstNode | undefined, 'name');
  return declaration.file !== undefined && name ? { file: declaration.file, range: name } : deploymentInstanceTargetSite(declaration);
}

function deploymentInstanceTargetSite(declaration: DeploymentDeclaration): ReferenceLocation | undefined {
  const target = declaration.node['target'] as { modelElement?: { value?: { $refNode?: CstNode } } } | undefined;
  const range = target?.modelElement?.value?.$refNode;
  return declaration.file !== undefined && range ? { file: declaration.file, range } : undefined;
}

function withReferenceComments(source: string, edit: TextEdit): TextEdit {
  const old = source.slice(edit.offset, edit.end);
  const comments = commentRanges(old).map(({ offset, end }) => old.slice(offset, end));
  if (comments.length === 0) return edit;
  const split = edit.newText.lastIndexOf('.') + 1 || edit.newText.length;
  const trivia = comments.map(comment => ` ${comment}${comment.startsWith('//') ? '\n' : ' '}`).join('');
  return { ...edit, newText: edit.newText.slice(0, split) + trivia + edit.newText.slice(split),
    ...(edit.copies && { copies: edit.copies.map(copy => copy.at < split ? copy : { ...copy, at: copy.at + trivia.length }) }) };
}

interface LogicalEndpointDeclaration {
  fqn: string;
  location: ReferenceLocation;
}

function logicalEndpointDeclaration(workspace: WorkspaceIndex, binding: AuthoredRelationshipMember['source']): LogicalEndpointDeclaration | undefined {
  if (!binding) return undefined;
  const location = workspace.declarationName(binding.fqn, binding.node) ?? workspace.declarationName(binding.fqn);
  return location && { fqn: binding.fqn, location };
}

/** Compare the same surviving relationship sites in one selected or consumer project. */
function rejectNewExtensionReceivers(
  current: ReadonlyMap<string, ParsedDocument>, prospective: ReadonlyMap<string, ParsedDocument>,
  before: WorkspaceIndex, after: WorkspaceIndex, carry: CarryReferenceLocation, field: string,
): void {
  const unresolved = new Map<string, ReturnType<typeof positionOf>>();
  for (const [file, doc] of current) {
    for (const relation of resolveRelations(doc.ast, before)) {
      if (relation.resolved) continue;
      const range = (relation.node as { $cstNode?: TextRange }).$cstNode;
      const carried = range && carry({ file, range });
      if (carried) unresolved.set(referenceSiteKey(carried), positionOf({ file, relation }));
    }
  }
  if (unresolved.size === 0) return;
  for (const [file, doc] of prospective) {
    for (const relation of resolveRelations(doc.ast, after)) {
      if (!relation.resolved) continue;
      const range = (relation.node as { $cstNode?: TextRange }).$cstNode;
      const old = range && unresolved.get(referenceSiteKey({ file, range }));
      if (!old || after.extendRelationBlocks(relationIdentity(relation)).length === 0) continue;
      throw new ReferencedRemovalError(field, 'a previously unresolved relationship would receive a surviving extension',
        [{ ...old, role: 'relationship-endpoint', cascadable: false }]);
    }
  }
}

/** Inheritance requires the same physical members; ordinal selection also requires the same order. */
function assertEffectiveRelationshipExtensions(
  workspace: WorkspaceIndex, relation: ResolvedRelation, proven: readonly AuthoredRelationshipMember[], file?: string,
): void {
  const effective = relation.resolved
    ? workspace.extendRelationBlocks(relationIdentity(relation)).filter(block => file === undefined || block.file === file)
    : [];
  if (effective.length === proven.length) {
    if (file === undefined) {
      const provenNodes = new Set(proven.map(block => block.node));
      if (effective.every(block => provenNodes.has(block.node))) return;
    } else if (effective.every((block, i) => block.node === proven[i]?.node)) {
      return;
    }
  }
  const sites = new Map([...effective, ...proven].map(block => [block.node, block]));
  throw new AuthoredExtendError('source', 'indeterminate-extend-set',
    'the effective extension addresses do not agree with the proven physical blocks', authoredExtendLocations([...sites.values()]));
}

function sameDeploymentBindings(
  before: readonly ReferenceLocation[], after: readonly ReferenceLocation[] | undefined, carry: CarryReferenceLocation,
): boolean {
  return after?.length === before.length && before.every((location, index) => sameReferenceLocation(location, after[index], carry));
}

function checkDeploymentRelationshipHierarchy(source: DeploymentTarget, target: DeploymentTarget, text: string, field: string): void {
  // LikeC4's deploymentRelationChecks compare the deployment IDs alone.
  if (!isSameHierarchy(source.deployment, target.deployment)) return;
  const detail = source.deployment === target.deployment
    ? `'${text}' is in '${target.deployment}', the source's own node or instance`
    : `'${source.deployment}' and '${target.deployment}' are parent and child`;
  throw new InvalidWriteError(field, `${detail}: LikeC4 rejects such a relationship (Invalid parent-child relationship)`);
}

function deploymentContainerSite(file: string, container: DeploymentAstNode | undefined): ReferenceLocation | undefined {
  const region = container?.$cstNode;
  const brace = region && collectLeaves(region).find(token => token.text === '{');
  return brace && { file, range: { offset: brace.offset, end: brace.end } };
}

function deploymentEndpointBinding(catalogue: ReferenceCatalogue, index: DeploymentIndex, endpoint: DeploymentTarget, field: string) {
  const deployment = catalogue.deploymentTargetBinding({ deployment: endpoint.deployment });
  if (!deployment) throw new InvalidWriteError(field + '.id', 'the endpoint deployment path has no unique physical declaration');
  const full = endpoint.element === undefined ? deployment : catalogue.deploymentTargetBinding(endpoint);
  if (endpoint.element === undefined) return { deployment, logical: [] };
  const instance = index.declarations(endpoint.deployment)[0];
  const declaredTarget = catalogue.entries().find(entry => entry.role === 'instance-of' && entry.node.$container?.$container === instance?.node);
  const provider = declaredTarget && catalogue.physicalBinding(declaredTarget);
  if (!full || !provider) throw new InvalidWriteError(field + '.element', 'the endpoint element has no unique physical provider or declaration');
  return { deployment, logical: [...provider, ...full.slice(deployment.length)] };
}

function verifyDeploymentRelationshipEndpoint(
  catalogue: ReferenceCatalogue, index: DeploymentIndex, relation: DeploymentAstNode, role: 'source' | 'target', endpoint: DeploymentTarget,
  expected: ReturnType<typeof deploymentEndpointBinding>, carry: CarryReferenceLocation, field: string = role, implicit = false,
): void {
  const entry = implicit ? undefined : catalogue.entries().find(candidate =>
    candidate.node === relation[role] && candidate.role === 'deployment-relationship-endpoint');
  const actual = implicit ? endpoint : entry?.target;
  if (!actual || !('deployment' in actual) || actual.deployment !== endpoint.deployment) {
    throw new InvalidWriteError(field + '.id', 'the staged endpoint does not retain its physical deployment binding');
  }
  if (actual.element !== endpoint.element) throw new InvalidWriteError(field + '.element', 'the staged endpoint resolves to a different element');
  const binding = deploymentEndpointBinding(catalogue, index, actual, field);
  if (!sameDeploymentBindings(expected.deployment, binding.deployment, carry)) {
    throw new InvalidWriteError(field + '.id', 'the staged endpoint does not retain its physical deployment binding');
  }
  if (!sameDeploymentBindings(expected.logical, binding.logical, carry)) {
    throw new InvalidWriteError(field + '.element', 'the staged endpoint does not retain its physical element binding');
  }
}

function requireAuthoredBindings(
  before: ReturnType<typeof planGeneration>, after: ReturnType<typeof planGeneration>,
  carry: CarryReferenceLocation, field: string, project: string, check: AuthoredReferenceCheck, moved?: MovedDeclarations,
): void {
  const changed = changedRequiredReference(
    before, after,
    old => check.sites?.get(referenceSiteKey(old)) ?? carry(old),
    entry => entry.target !== undefined,
    entry => check.removed?.some(({ file, range }) => entry.file === file && within(range, entry.offset, entry.end)) ?? false,
    {
      fullDeploymentPath: true,
      carryDeclaration: carryMovedDeclarations(carry, moved),
      ...(check.deploymentMove && check.substitute && { sameAuthoredBinding: (old, current, sources, targets) => {
        const original = old.entry.target!;
        const written = current.entry.target!;
        const transported = check.deploymentMove!;
        const physical = carryMovedDeclarations(carry, moved);
        const insideMove = (site: ReferenceLocation): boolean => site.file === transported.file &&
          within(transported.range, site.range.offset, site.range.end);
        if (old.entry.role === 'instance-of' && insideMove(old.entry)) {
          return sameReferenceLocation(sources.at(-1), targets.at(-1), physical);
        }
        if (!('deployment' in original) || !('deployment' in written)) return undefined;
        const prefixes = (id: string): string[] => {
          const segments = id.split('.');
          return segments.map((_, index) => segments.slice(0, index + 1).join('.'));
        };
        const oldPath = prefixes(original.deployment);
        const newPath = prefixes(written.deployment);
        for (let i = 0; i < oldPath.length; i++) {
          const index = newPath.indexOf(check.substitute!.deployment(oldPath[i]!));
          if (index !== -1 && !sameReferenceLocation(sources[i], targets[index], physical)) return false;
        }
        if (!sameReferenceLocation(sources[oldPath.length - 1], targets[newPath.length - 1], physical)) return false;
        if (!original.element) return true;
        if (!sameReferenceLocation(sources.at(-1), targets.at(-1), physical)) return false;
        return insideMove(sources[oldPath.length - 1]!) ||
          sameDeploymentBindings(sources.slice(oldPath.length, -1), targets.slice(newPath.length, -1), physical);
      } }),
      retainsUnprovenBinding: (old, current) => {
        if (old.target?.key !== current.target?.key || old.text !== current.text ||
            old.frames.length !== current.frames.length || old.frames.some((frame, i) => frame !== current.frames[i]) ||
            check.sites?.has(referenceSiteKey(old.entry)) || !sameReferenceLocation(old.entry, current.entry, carry)) return false;
        const previous = before.catalogue.deploymentEndpointEvidence(old.entry);
        const staged = after.catalogue.deploymentEndpointEvidence(current.entry);
        return previous !== undefined && staged?.length === previous.length && previous.every(([key, location], i) =>
          key === staged[i]![0] && sameReferenceLocation(location, staged[i]![1], carry));
      },
      ...(check.substitute && {
        expectedTarget: record => check.substitute!.key(record.target!.key),
        expectedElement: fqn => check.substitute!.element(fqn),
      }),
    },
  );
  if (changed) throw projectReferenceError(project, field, changed.entry, 'cannot be proved to retain its authored binding');
}

interface DeclarationReferenceCheck {
  receiver: 'model' | 'deployment';
  id: string;
  file: string;
  range?: TextRange;
  enclosingExtend?: TextRange;
  field: string;
  replaced?: readonly ReferenceLocation[];
}

const DECLARATION_PATCH_FIELDS = new Set(['title', 'summary', 'description', 'technology', 'tags', 'links', 'style', 'metadata']);

function checkDeclarationPatchFields(patch: object, receiver: string, receiverFields: readonly string[]): void {
  for (const key of Reflect.ownKeys(patch)) {
    if (typeof key !== 'string' || (!DECLARATION_PATCH_FIELDS.has(key) && !receiverFields.includes(key))) {
      throw new InvalidWriteError(String(key), `unsupported field for a ${receiver} update`);
    }
  }
}

function isReplacedReference(entry: CatalogueEntry, replacements: readonly ReferenceLocation[] | undefined): boolean {
  return replacements?.some(({ file, range }) => entry.file === file && entry.offset === range.offset && entry.end === range.end) ?? false;
}

function carryMovedDeclarations(carry: CarryReferenceLocation, moved?: MovedDeclarations): CarryReferenceLocation {
  return (old) => {
    const pair = old.file === moved?.from ? moved.names.get(old.range.offset) : undefined;
    return pair?.original.end === old.range.end ? pair.current : carry(old);
  };
}

/** Follow a carried token's start through the narrow reference rewrites of one planning pass. */
function rewrittenReferenceStart(offset: number, edits: readonly TextEdit[]): number | undefined {
  let shift = 0;
  for (const edit of edits) {
    if (edit.end <= offset) shift += edit.newText.length - (edit.end - edit.offset);
    else if (edit.offset > offset) break;
    else return edit.offset === offset ? offset + shift : undefined;
  }
  return offset + shift;
}

function pairMovedDeclarationNames(
  before: ParsedDocument,
  moved: { file: string; destination: string } & TextRange,
  after: ParsedDocument,
  inserted: TextRange,
  destinationOf?: (range: TextRange) => ReferenceLocation | undefined,
  field = 'parent',
): MovedDeclarations {
  const subtree = (doc: ParsedDocument, root: TextRange) => {
    const declarations: Array<{ fqn: string; range: TextRange }> = [];
    forEachElementDeclaration(doc.ast, (node, fqn) => {
      const cst = node.$cstNode;
      if (!cst || cst.offset < root.offset || cst.end > root.end) return;
      const name = GrammarUtils.findNodeForProperty(cst, 'name');
      if (!name) throw new Error('Internal error: a declaration in the moved subtree has no name token');
      declarations.push({ fqn, range: { offset: name.offset, end: name.end } });
    });
    return declarations;
  };
  const original = subtree(before, moved);
  const current = subtree(after, inserted);
  const oldRoot = original[0]?.fqn;
  const newRoot = current[0]?.fqn;
  if (!oldRoot || !newRoot || original.length !== current.length || original.some((old, i) => {
    const next = current[i]!;
    const destination = destinationOf?.(old.range)?.range;
    return (destinationOf !== undefined && (destination?.offset !== next.range.offset || destination?.end !== next.range.end)) ||
      old.fqn.slice(oldRoot.length) !== next.fqn.slice(newRoot.length) ||
      before.fullText.slice(old.range.offset, old.range.end) !== after.fullText.slice(next.range.offset, next.range.end);
  })) {
    if (destinationOf) throw new InvalidWriteError(field, 'the staged declaration tree differs from the authored moved tree');
    throw new Error('Internal error: the inserted elements differ from the moved declaration tree');
  }
  return { from: moved.file, names: new Map(original.map(({ range }, i) => [
    range.offset, { original: range, current: { file: moved.destination, range: current[i]!.range } },
  ])) };
}

function copiedFileRanges(source: string, edits: readonly TextEdit[]): SourceCopy[] {
  return sourceCopies(source, 0, source.length, withLineEnding(edits, lineEndingOf(source)));
}

function carryLocations(copies: ReadonlyMap<string, readonly SourceCopy[]>, unique = false): CarryReferenceLocation {
  return (old) => {
    const spans = copies.get(old.file);
    if (!spans) return old; // this physical file is outside the write set
    const candidates = unique
      ? spans.filter(span => span.offset <= old.range.offset && old.range.end <= span.end)
      : spans;
    if (unique && candidates.length !== 1) return undefined;
    const range = carryReferenceRange(old.range, candidates);
    return range && { file: old.file, range };
  };
}

/** A subject's declaration node, as the subject report finds it again by type and offset. */
interface MetadataSubjectNode {
  $type: string;
  $cstNode?: { offset: number; end: number; range?: { start?: { line?: number; character?: number } } };
}

/** A subject's identity: a {@link MetadataSubject} without its declaration. */
type MetadataSubjectIdentity = MetadataSubject extends infer S ? S extends MetadataSubject ? Omit<S, 'file' | 'sourceRange'> : never : never;

/** A subject of a metadata owner at its declaration (lc4m-15.79 ИНВ-7, D12). */
interface MetadataSubjectSite {
  type: MetadataSubject['type'];
  file: string;
  node: MetadataSubjectNode;
  /** The identity reported when the existing read of the type does not report the subject */
  identity: MetadataSubjectIdentity;
}

/** A subject with what the report says of it in one state. */
interface MetadataSubjectReport {
  site: MetadataSubjectSite;
  entry: MetadataSubjectEntry;
}

/** The body a metadata owner selects (lc4m-15.79 ИНВ-10). */
interface ResolvedMetadataOwner {
  file: string;
  body: BodyOwnerNode;
  subjects: MetadataSubjectSite[];
}

function relationshipSubjectIdentity(
  sourceFqn: string, targetFqn: string, bidirectional: boolean, kind: string | undefined, title: string | undefined,
): MetadataSubjectIdentity {
  return {
    type: 'relationship', sourceFqn, targetFqn, bidirectional,
    ...(kind !== undefined && { kind }), ...(title !== undefined && title !== '' && { title }),
  };
}

function deploymentRelationshipIdentity(info: DeploymentRelationshipInfo): MetadataSubjectIdentity {
  const { source, target, bidirectional, kind, title } = info;
  return { type: 'deploymentRelationship', source, target, bidirectional, ...(kind !== undefined && { kind }), ...(title !== undefined && { title }) };
}

function subjectIdentity(entry: MetadataSubjectEntry): MetadataSubjectIdentity {
  const { file: _file, sourceRange: _range, present: _present, metadata: _metadata, ...identity } = entry;
  return identity as MetadataSubjectIdentity;
}

/** `offset` of the original text in the text `edits` produce; an edit ending at or before it shifts it. */
function carriedOffset(offset: number, edits: readonly TextEdit[]): number {
  let carried = offset;
  for (const edit of edits) {
    if (edit.end <= offset) carried += edit.newText.length - (edit.end - edit.offset);
  }
  return carried;
}

/** The reads of one state a subject report uses, see `subjectReads`. */
interface SubjectReads {
  /** The relationship a file's read reports with this declaration range and direction. */
  relationship(file: string, range: { offset: number; end: number }, bidirectional: boolean): RelationshipInfo | undefined;
  /** The FQN of the element declared by `node` in `file`. */
  elementFqn(file: string, node: object): string | undefined;
  /** The id of the deployment node or instance declared by `node`. */
  deploymentId(node: object): string | undefined;
  /** The deployment relationship the reads report at this file and offset. */
  deploymentRelationship(file: string, offset: number): DeploymentRelationshipInfo | undefined;
  /** The AST node of type `type` whose source starts at `offset` in `file`. */
  declarationAt(file: string, type: string, offset: number): MetadataSubjectNode | undefined;
}

/** The source range `[offset, end)` of `text`, with its 0-based line and column. */
function textRange(text: string, offset: number, end: number): SourceRange {
  const before = text.slice(0, offset);
  const breaks = before.match(/\r\n|\r|\n/g) ?? [];
  const lineStart = before.search(/[^\r\n]*$/);
  return { offset, end, line: breaks.length, column: offset - lineStart };
}

/** Whether two effective metadata maps are equal: key sets, JSON types and array items in order (ИНВ-7). */
function sameMetadata(a: MetadataMap, b: MetadataMap): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(key => {
    if (!Object.hasOwn(b, key)) return false;
    const left = a[key]!;
    const right = b[key]!;
    if (Array.isArray(left) || Array.isArray(right)) {
      return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, i) => item === right[i]);
    }
    return left === right;
  });
}

/** Append `edits` to the group of `file` (empty lists are ignored). */
function addEditGroup(editsByFile: Map<string, TextEdit[]>, file: string, edits: TextEdit[]): void {
  if (edits.length === 0) return;
  editsByFile.set(file, [...(editsByFile.get(file) ?? []), ...edits]);
}

/** The global definition `node` is written in, by type and name; undefined outside `global { }`. */
function enclosingGlobal(node: { $container?: unknown }): { type: GlobalType; name: string } | undefined {
  for (let up = node.$container as { $type?: string; $container?: unknown; [k: string]: unknown } | undefined; up; up = up.$container as typeof up) {
    const type = GLOBAL_AST_TYPES[up.$type ?? ''];
    if (type) return { type, name: globalDefinitionName(up) };
  }
  return undefined;
}

/** The name of the global definition `node`: the `name` of a group, the `id` of a global style or style group. */
function globalDefinitionName(node: { $type?: string; [k: string]: unknown }): string {
  const id = node.$type === 'GlobalStyle' || node.$type === 'GlobalStyleGroup' ? (node['id'] as { name?: unknown } | undefined)?.name : node['name'];
  return typeof id === 'string' ? id : '';
}

/** Roles a cascade edits: a rule item or a step statement at a modelled place (FR-001, FR-003). */
const CASCADED_ROLES: ReadonlySet<CatalogueRole> = new Set(['predicate-item', 'step-endpoint', 'style-target', 'rank-target', 'global-reference']);

/**
 * The reference catalogue and snapshot of a planning generation of the
 * documents (a rename or move in progress, held in memory).
 */
function planGeneration(
  documents: ReadonlyMap<string, ParsedDocument>,
  workspace: WorkspaceIndex = new WorkspaceIndex([...documents].map(([file, doc]) => ({ file, ast: doc.ast }))),
  project?: string,
): { catalogue: ReferenceCatalogue; snapshot: ReferenceSnapshot; workspace: WorkspaceIndex; deployments: DeploymentIndex; views: ViewIndex } {
  const docs = [...documents].map(([file, doc]) => ({ file, ast: doc.ast }));
  const deployments = new DeploymentIndex(docs, workspace.fileKey);
  const views = new ViewIndex(docs, workspace.fileKey);
  const catalogue = buildReferenceCatalogue(workspace, deployments, views, project);
  return { catalogue, snapshot: takeReferenceSnapshot(catalogue, deployments), workspace, deployments, views };
}

/** Throw on `type` when it is not a kind type (`element`, `relationship`, `deploymentNode`). */
/**
 * Whether `place` names a kind of type `type`: a place of that type, or a
 * shared place (`where … kind is`, participant kind conditions) for an
 * element or deployment node kind — never for a relationship kind (FR-002).
 */
function namesKindOf(place: KindPlace, type: KindType): boolean {
  return place.kindType === type || (place.kindType === 'shared' && type !== 'relationship');
}

/** The classes of the unmodelled-name inventory a name of kind type `type` has: its own, and the shared one for element and deployment node kinds. */
function kindNameClasses(type: KindType): UnmodelledNameClass[] {
  switch (type) {
    case 'element':
      return ['elementKind', 'sharedKind'];
    case 'deploymentNode':
      return ['deploymentNodeKind', 'sharedKind'];
    case 'relationship':
      return ['relationshipKind'];
  }
}

function checkKindType(type: unknown): asserts type is KindType {
  if (type !== 'element' && type !== 'relationship' && type !== 'deploymentNode') {
    throw new InvalidWriteError('type', `${JSON.stringify(type)} is not a kind type: expected element, relationship or deploymentNode`);
  }
}

/** Whether a cascade removes the view statement of `entry` (a rule item or a step at a modelled place). */
function isCascadableStatement(entry: CatalogueEntry): boolean {
  return (
    !entry.unmodelled &&
    CASCADED_ROLES.has(entry.role) &&
    (entry.statementClass === 'rule' || entry.statementClass === 'step') &&
    entry.containers.length > 0
  );
}

/** Whether `node` lies inside (or is) one of `nodes`. */
function isInsideAny(node: { $container?: unknown }, nodes: ReadonlySet<object>): boolean {
  for (let up: { $container?: unknown } | undefined = node; up; up = up.$container as { $container?: unknown } | undefined) {
    if (nodes.has(up)) return true;
  }
  return false;
}

/** The `extends` references of the views that extend view `id`, directly or through other views (D113). */
function extendsChain(catalogue: ReferenceCatalogue, id: string, seen = new Set<string>()): CatalogueEntry[] {
  if (seen.has(id)) return [];
  seen.add(id);
  return catalogue
    .toView(id)
    .filter((entry) => entry.role === 'view-extends')
    .flatMap((entry) => [entry, ...(entry.view?.id !== undefined ? extendsChain(catalogue, entry.view.id, seen) : [])]);
}

/** A catalogue entry for a rejection message, e.g. `instance 'prod.api' (instanceOf 'app.api')`. */
function describeEntry(entry: CatalogueEntry, instanceIds: ReadonlyMap<object, string>): string {
  const inView = entry.view?.id !== undefined ? ` in view '${entry.view.id}'` : '';
  if (entry.role === 'instance-of') {
    const id = instanceIds.get((entry.node.$container?.$container ?? {}) as object);
    return `instance '${id ?? ''}' (instanceOf '${entry.text}')`;
  }
  return `${entry.description} '${entry.text}'${inView} (${entry.role})`;
}

/** The `extend X { ... }` nodes of `doc` whose X is `fqn` or below it. */
function extendElementNodes(doc: ParsedDocument, fqn: string): object[] {
  const nodes: object[] = [];
  for (const model of doc.ast.models ?? []) {
    for (const item of model.elements ?? []) {
      if (item.$type !== 'ExtendElement') continue;
      const target = readStrictFqnRef(item.element);
      if (target !== undefined && isSameOrDescendant(target, fqn)) nodes.push(item);
    }
  }
  return nodes;
}

/** Whether `[offset, end)` lies inside `range` (false without a range). */
function within(range: { offset: number; end: number } | undefined, offset: number, end: number): boolean {
  return range !== undefined && offset >= range.offset && end <= range.end;
}

/** True when `fqn` equals `ancestor` or is nested below it. */
function isSameOrDescendant(fqn: string, ancestor: string): boolean {
  return fqn === ancestor || fqn.startsWith(ancestor + '.');
}

/** True when range `inner` lies entirely inside range `outer`. */
function isWithin(
  inner: { offset: number; end: number },
  outer: { offset: number; end: number },
): boolean {
  return inner.offset >= outer.offset && inner.end <= outer.end;
}

/** True when a body contributes tags, links or metadata. */
function hasContributions(contribution: Decorations): boolean {
  return contribution.tags !== undefined || contribution.links !== undefined || contribution.metadata !== undefined;
}

/**
 * The ranges of the text that applying `edits` to `source` produces which
 * hold the edits' new text (written with the line ending of `source`, as
 * `applyEditsToFile` writes it).
 */
function insertedRanges(source: string, edits: readonly TextEdit[]): TextRange[] {
  let shift = 0;
  return withLineEnding(edits, lineEndingOf(source))
    .sort((a, b) => a.offset - b.offset || a.end - b.end)
    .map(({ offset, end, newText }) => {
      const range = { offset: offset + shift, end: offset + shift + newText.length };
      shift += newText.length - (end - offset);
      return range;
    });
}

/** The field a rule write reports a refused edit or a changed reference on: the part of the rule that holds its references. */
function ruleField(rule: ViewRuleSpec): string {
  switch (rule.kind) {
    case 'include':
    case 'exclude':
      return 'rule.expression';
    case 'style':
    case 'rank':
      return 'rule.targets';
    case 'globalPredicate':
    case 'globalStyle':
      return 'rule.name';
    default:
      return 'rule';
  }
}
