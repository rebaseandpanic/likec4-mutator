export { C4Parser } from './parser/parser.js';
export { C4Query } from './query/query.js';
export { buildFqnIndex, resolveFqnRef } from './query/fqn.js';
export { WorkspaceIndex } from './query/workspace-index.js';
export type { ParsedDocument, ParseError } from './parser/types.js';
export type {
  WorkspaceDocument,
  WorkspaceDocumentAst,
  ExtendBlockRef,
  ExtendElementNode,
  ExtendRelationBlockRef,
} from './query/workspace-index.js';
export type { ExtendRelationNode, RelationIdentity } from './query/relation-extends.js';
export type {
  DeploymentInstanceFilter,
  DeploymentNodeFilter,
  DeploymentRelationshipFilter,
} from './query/deployment-query.js';
export type {
  DeploymentEndpoint,
  DeploymentInstanceInfo,
  DeploymentNodeInfo,
  DeploymentNodeKindDefaults,
  DeploymentRelationshipInfo,
  ElementDecorations,
  ElementInfo,
  ImportedElementOrigin,
  ExtendAddress,
  AuthoredExtendAddress,
  ExtendContribution,
  KindDefaults,
  ElementKindDefaults,
  RelationshipKindDefaults,
  RelationshipInfo,
  SourceRange,
  SpecificationInfo,
  SpecificationColorDetail,
  SpecificationTagDetail,
  GlobalDefinitionInfo,
  GlobalPredicateGroupInfo,
  GlobalStyleGroupInfo,
  GlobalStyleInfo,
  GlobalsInfo,
  GlobalType,
  ViewAddress,
  ViewAutoLayout,
  ViewElementExpression,
  ViewGlobalReference,
  ViewInfo,
  ComputedViewInfo,
  ComputedViewProvenance,
  ViewLayoutDirection,
  ViewOpaqueRuleKind,
  ViewPredicateItem,
  ViewReference,
  ViewRelationExpression,
  ViewOrder,
  ViewRankValue,
  ViewRelationKind,
  ViewRouting,
  ViewRuleAddress,
  ViewSelector,
  BlockType,
  BlockAddress,
  BlockInfo,
  ViewsBlockAddress,
  ViewsBlockStyleAddress,
  ViewRuleInfo,
  ViewRuleKind,
  ViewRuleTarget,
  ViewStepAddress,
  ViewFlowInfo,
  ViewFlowPartInfo,
  ViewFlowAddress,
  ViewFlowRemovalResult,
  ViewFlowPartMoveResult,
  ImplicitFlowRemoval,
  ViewStepBody,
  ViewStepInfo,
  ViewStepStatementBase,
  ViewStepStatementInfo,
  ViewStepWriteResult,
  ViewText,
  ViewType,
  ViewVariant,
  ViewWhereCondition,
  ViewWhereLeaf,
  ViewWithProperties,
  ViewsBlockInfo,
  ViewWriteResult,
  MoveViewOptions,
  MoveViewResult,
  GlobalWriteResult,
  MetadataAttributeAnchor,
  MetadataGrouping,
  MetadataInsertPosition,
  MetadataOccurrenceEdit,
  MetadataOccurrenceResult,
  MetadataOccurrenceValue,
  MetadataOwner,
  MetadataOwnerKey,
  MetadataOwnerSelectors,
  MetadataSourceAttribute,
  MetadataSourceBlock,
  MetadataSourceInfo,
  MetadataSubject,
  MetadataSubjectChange,
  MetadataSubjectDeclaration,
  MetadataSubjectEntry,
  MetadataValueForm,
} from './query/types.js';
export type { DeploymentTarget, LinkedTarget } from './query/deployment-resolver.js';
export type {
  KindConnectorContext,
  KindExpressionConstruct,
  KindExpressionContext,
  KindPlaceRole,
  KindTagsContext,
} from './query/kind-places.js';

// Mutation layer — public classes and option types
export { LikeC4Mutator } from './mutator/mutator.js';
export type { GlobalRuleAddress, GlobalStylePatch, GlobalStyleSpec } from './mutator/global-ops.js';
export type { ViewFlowBodySpec, ViewFlowBranchSpec, ViewFlowPartSpec, ViewFlowSpec, ViewFlowTitlePatch } from './mutator/flow-ops.js';
export type { ViewAuthoredStatement, ViewAuthoredFlowBodySpec, ViewAuthoredFlowPartSpec, ViewAuthoredFlowSpec } from './mutator/flow-ops.js';
export type {
  ViewChainAddress, ViewChainFirstSegmentSpec, ViewChainSegmentAddress, ViewChainSegmentSpec, ViewChainSpec,
} from './mutator/chain-ops.js';
export type { ProjectValidationOptions, ValidationRecord } from './validation/likec4-check.js';
export {
  AuthoredExtendError,
  GeneratedViewsUnavailableError,
  InvalidWriteError,
  MetadataOccurrenceError,
  ReferencedRemovalError,
  ViewIdentityError,
} from './mutator/write-checks.js';
export { LikeC4Workspace, type WorkspaceProject } from './workspace/workspace.js';
export { WorkspaceConfigError, type EffectiveProjectConfig } from './workspace/config.js';
export type { SuppliedWorkspaceInput, WorkspaceWarning } from './workspace/discovery.js';
export { WorkspacePathError } from './workspace/paths.js';
export { WorkspaceProjectError } from './workspace/registry.js';
export type { SourceAddress } from './workspace/source-address.js';
export type { ImportDeclaration, ImportItem, ImportTarget } from './query/import-index.js';
export type { CustomLibraryIcon, LibraryIcon, LibraryIconUse } from './query/icon-index.js';
export type { AddLibraryIconOptions, RemoveLibraryIconSelector, RenameLibraryIconSelector } from './mutator/icon-ops.js';
export type { AddImportOptions, ImportPatch, RemoveImportSelector, UpdateImportSelector } from './mutator/import-ops.js';
export { RelationshipAmbiguityError } from './mutator/relationship-selector.js';
export type { RelationshipExtendSelector } from './mutator/relationship-selector.js';
export type { ElementExtendSelector, ExtendContributionPatch } from './mutator/extend-ops.js';
export type {
  ConflictingReference,
  IncompatibleItem,
  IncompatibleItemKind,
  MetadataOccurrenceReason,
  ReferenceBinding,
  RelatedConstruct,
  RemovalReference,
  RemovalReferenceRole,
  ViewIdentityReason,
  ViewRuleText,
} from './mutator/write-checks.js';
export type {
  AutoLayoutRulePatch,
  GlobalReferenceRuleSpec,
  GlobalRuleItemAddress,
  GlobalTargetAddress,
  GlobalTargetListAddress,
  GroupRuleSpec,
  IncludeAncestorsRuleSpec,
  RankRuleSpec,
  RuleItemPatch,
  RulePartAddress,
  StylePatch,
  StyleRuleSpec,
  ViewRuleItemAddress,
  ViewRulePatch,
  ViewRuleSpec,
  ViewRuleTargetAddress,
  ViewRuleUpdatePatch,
  ViewsBlockStyleTargetAddress,
  WherePatch,
  WithPatch,
} from './mutator/rule-specs.js';
export type {
  AddDeploymentExtendOpts,
  AddDeploymentInstanceOpts,
  AddDeploymentNodeOpts,
  AddDeploymentRelationshipOpts,
  AddElementOpts,
  AddUnnamedViewOpts,
  AddUnnamedViewResult,
  AddViewOpts,
  CascadedReference,
  RemoveOptions,
  UpdateViewPatch,
  ViewStepPatch,
  ViewStepSpec,
  DeploymentExtendSelector,
  DeploymentIdentityResult,
  MoveDeploymentNodeTarget,
  MoveDeploymentInstanceTarget,
  DeploymentRelationshipSelector,
  RemoveDeploymentExtendResult,
  RemoveDeploymentInstanceResult,
  RemoveDeploymentNodeResult,
  RemoveDeploymentRelationshipResult,
  RemoveElementResult,
  RenameElementResult,
  MoveElementResult,
  MoveElementTarget,
  SpecificationWriteResult,
  RemoveColorOptions,
  RemoveColorResult,
  CascadedColorReference,
  AddExtendResult,
  AddElementExtendOpts,
  AddRelationshipExtendOpts,
  ExtendContributions,
  AddKindOpts,
  KindLink,
  KindType,
  UpdateKindPatch,
  RemoveRelationshipResult,
  RelationshipCandidate,
  RelationshipPosition,
  RelationshipSelector,
  UpdateDeploymentInstancePatch,
  UpdateDeploymentInstanceResult,
  UpdateDeploymentNodePatch,
  UpdateDeploymentNodeResult,
  UpdateDeploymentRelationshipPatch,
  UpdateDeploymentRelationshipResult,
  UpdateElementResult,
  UpdateElementPatch,
  UpdateRelationshipMatcher,
  UpdateRelationshipPatch,
  UpdateRelationshipResult,
} from './mutator/mutator.js';
export type { AddTagOpts, UpdateTagPatch } from './mutator/specification-ops.js';
export type { ElementStyle, RelationshipStyle } from './mutator/codegen.js';
export type { ElementStylePatch, RelationshipStylePatch } from './mutator/style-ops.js';
export type { ElementInlineTextKey, ElementTextPlacement, TextInput, UpdateElementTextPlacement } from './mutator/text-values.js';
export type { DeclaredMetadataMap, MetadataMap } from './mutator/metadata-ops.js';
export type { MetadataInput, MetadataPatch } from './mutator/metadata-values.js';

// Codegen helpers — useful for consumers that want to preview generated text
export { generateElement, generateRelationship, generateView } from './mutator/codegen.js';
export type {
  DeclarationForm,
  GenerateElementOpts,
  GenerateRelationshipOpts,
  GenerateViewOpts,
} from './mutator/codegen.js';
export { DeploymentRelationshipAmbiguityError, type DeploymentRelationshipAddress, type DeploymentRelationshipCandidate } from './mutator/deployment-ops.js';
