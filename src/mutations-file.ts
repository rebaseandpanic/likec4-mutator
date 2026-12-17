/**
 * Shape and validation of the JSON file consumed by the CLI `apply` command.
 *
 * The file is untrusted input: `JSON.parse` gives no type guarantees, and a
 * value of the wrong type (e.g. `"tags": "internal"` instead of an array) would
 * otherwise flow into the mutator and be misinterpreted — a string is iterable
 * and would become one tag per character.  {@link parseMutationsFile} checks
 * every field the `apply` command reads, rejects fields it does not know (a
 * misspelled field would otherwise be silently ignored) and reports the first
 * violation with its JSON path, e.g. `mutations[2].links[0].url`.  The link
 * URLs of every operation that accepts links are among these checks, so a
 * malformed URL is reported before the source is loaded and before any
 * mutation runs.
 */
import { checkRelationshipPlacements, DECLARATION_FORMS, type DeclarationForm, type ElementStyle, type RelationshipPlacements, type RelationshipStyle } from './mutator/codegen.js';
import type { AddKindOpts, UpdateKindPatch } from './mutator/specification-ops.js';
import type { ElementStylePatch, RelationshipStylePatch } from './mutator/style-ops.js';
import {
  checkAddImportIntoShape, checkImportPatchShape, checkImportSelectorShape, checkSourceAddressShape,
  type AddImportOptions, type ImportPatch, type RemoveImportSelector, type UpdateImportSelector,
} from './mutator/import-ops.js';
import type { AddLibraryIconOptions, RemoveLibraryIconSelector, RenameLibraryIconSelector } from './mutator/icon-ops.js';
import type { SourceAddress } from './workspace/source-address.js';
import {
  ELEMENT_INLINE_TEXT_KEYS, readElementTextPlacement, readTextInput,
  type ElementTextPlacement, type TextInput, type UpdateElementTextPlacement,
} from './mutator/text-values.js';
import { checkDeclarationTextInputs, checkLogicalExtendPlacement, type DeclarationPropertyPatch } from './mutator/element-ops.js';
import { checkDeploymentExtendPlacement, checkDeploymentRelationshipIdentity, checkDeploymentRelationshipPlacement, checkDeploymentMoveTarget, checkEndpointForm, checkSelectorForm, type DeploymentExtendSelector, type DeploymentRelationshipSelector, type MoveDeploymentInstanceTarget, type MoveDeploymentNodeTarget } from './mutator/deployment-ops.js';
import { checkLogicalRelationshipEndpoint, checkRelationshipExtendPlacement, checkRelationshipIdentity, type RelationshipIdentityPatch } from './mutator/relationship-ops.js';
import { checkRelationshipExtendSelector, type RelationshipExtendSelector } from './mutator/relationship-selector.js';
import { checkExtendAddress, checkExtendContributionPatch, type ElementExtendSelector, type ExtendContributionPatch } from './mutator/extend-ops.js';
import type { MetadataInput, MetadataPatch } from './mutator/metadata-values.js';
import { checkMetadataOwnerShape } from './mutator/metadata-owner.js';
import { checkOccurrenceEdit, checkOccurrenceValue } from './mutator/metadata-occurrence.js';
import { MetadataOccurrenceError } from './mutator/write-checks.js';
import type { MetadataOccurrenceEdit, MetadataOwner } from './query/types.js';
import type { BlockAddress, BlockType, DeploymentEndpoint, ExtendAddress, GlobalType, ViewFlowAddress, ViewRuleAddress, ViewSelector, ViewsBlockAddress, ViewsBlockStyleAddress, ViewStepAddress } from './query/types.js';
import type { GlobalRuleAddress, GlobalStylePatch } from './mutator/global-ops.js';
import type { ViewStepPatch, ViewStepSpec } from './mutator/step-ops.js';
import {
  checkChainSegmentInput, checkViewChainSpec, type ViewChainAddress, type ViewChainFirstSegmentSpec,
  type ViewChainSegmentAddress, type ViewChainSegmentSpec, type ViewChainSpec,
} from './mutator/chain-ops.js';
import { checkViewSelector } from './mutator/view-address.js';
import {
  checkFlowAddress, checkFlowPath, checkFlowTitlePatch, checkInitialViewSteps, checkStructuredStep, checkViewFlowPartSpec, checkViewFlowSpec,
  type ViewAuthoredFlowPartSpec, type ViewAuthoredFlowSpec, type ViewAuthoredStatement, type ViewFlowTitlePatch,
} from './mutator/flow-ops.js';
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
} from './mutator/rule-specs.js';
import {
  compositeAddressShape,
  globalTargetListShape,
  globalNameShape,
  globalTypeShape,
  itemPatchShape,
  itemTextShape,
  partAddressShape,
  ruleAddressShape,
  targetTextShape,
  viewsBlockAddressShape,
  blockTypeShape,
  blockAddressShape,
} from './mutator/part-inputs.js';
import {
  InvalidWriteError,
  checkAutoLayout,
  checkBodyIcon,
  checkViewsFolder,
  checkLinks,
  type ViewRuleText,
  checkElementName,
  checkKind,
  checkMetadata,
  checkReferenceForm,
  checkReferenceInput,
  checkStyle,
  checkDeclarationStylePatch,
  checkTags,
  checkNewViewId,
  checkNewViewVariant,
  checkViewId,
  checkViewIncludes,
  autoLayoutPatchShape,
} from './mutator/write-checks.js';

export interface LinkSpec {
  url: string;
  label?: string;
}

export interface AddElementMutation {
  op: 'addElement';
  block?: BlockAddress;
  /** FQN of the parent element; absent (or empty) adds a model-level element */
  parent?: string;
  kind: string;
  id: string;
  declarationForm?: DeclarationForm;
  textPlacement?: ElementTextPlacement;
  /** Absent: LikeC4 shows the kind's title, else the name */
  title?: TextInput;
  /** Model-level elements only: the loaded file to write into */
  file?: string;
  extend?: ExtendAddress;
  summary?: TextInput;
  description?: TextInput;
  technology?: TextInput;
  tags?: string[];
  links?: LinkSpec[];
  style?: ElementStyle;
  metadata?: MetadataInput;
  bodyIcon?: string;
}

export interface AddRelationshipMutation extends RelationshipPlacements {
  op: 'addRelationship';
  block?: BlockAddress;
  source: string;
  target: string;
  extend?: ExtendAddress;
  label?: TextInput;
  description?: TextInput;
  technology?: TextInput;
  tags?: string[];
  links?: LinkSpec[];
  metadata?: MetadataInput;
  style?: RelationshipStyle;
  /** A declared relationship kind (lc4m-15.30 US-8) */
  kind?: string;
  /** How `kind` is written: `bracket` (`-[kind]->`, default) or `dot` (`.kind`) */
  kindForm?: 'bracket' | 'dot';
  /** Written `<->` */
  bidirectional?: boolean;
  /** `top` (default) or `nested` in the source's declaration body */
  placement?: 'top' | 'nested';
  /** The loaded file of a top-level relationship */
  file?: string;
  /** Accept an existing `extend a -> b` block of the same identity (D83) */
  shared?: boolean;
}

export interface AddViewMutation {
  /** Existing destination views block. Any explicit folder must agree. */
  block?: BlockAddress;
  op: 'addView';
  /** The new view's id; `null` creates an unnamed element view (see `LikeC4Mutator.addView`) */
  id: string | null;
  type: 'element' | 'dynamic' | 'deployment';
  target?: string;
  title?: TextInput;
  /** Include rules, one `include` statement each; see `GenerateViewOpts.includes`. */
  includes?: string[];
  /** Layout directive; `''` or `null` writes none (see `LikeC4Mutator.addView`) */
  autoLayout?: string | null;
  description?: TextInput;
  /** The element view the new element view extends */
  extends?: string;
  /** The view's tags (declared tags only) */
  tags?: string[];
  /** The view's links */
  links?: LinkSpec[];
  /** A dynamic view's display variant */
  variant?: 'diagram' | 'sequence';
  /** Initial statements of a new dynamic view. */
  steps?: ViewAuthoredStatement[];
  /** The loaded file the view is written to */
  file?: string;
  /** The folder of the `views` block the view goes into; `null` or `''`: a block without folder */
  folder?: string | null;
}

/** `LikeC4Mutator.updateView`: `null` removes `title`, `description`, `autoLayout`. */
export interface UpdateViewMutation {
  /** Existing destination views block. Any explicit folder must agree. */
  block?: BlockAddress;
  op: 'updateView';
  id: ViewSelector;
  title?: TextInput | null;
  description?: TextInput | null;
  tags?: string[];
  links?: LinkSpec[];
  autoLayout?: string | null;
  order?: number | null;
  routing?: 'spline' | 'ortho' | null;
  variant?: 'diagram' | 'sequence' | null;
  /** The folder whose `views` block the declaration moves into; `null` or `''`: a block without folder */
  folder?: string | null;
  /** An element view's `of` element; `null` clears it */
  target?: string | null;
  /** An element view's `extends` parent; `null` clears it */
  extends?: string | null;
  /** The view type after the update: `element`, `dynamic` or `deployment` */
  type?: 'element' | 'dynamic' | 'deployment';
}

/** `LikeC4Mutator.renameView`: a named view's id and the id it is renamed to. */
export interface RenameViewMutation {
  op: 'renameView';
  id: string;
  newId: string;
}

/** `LikeC4Mutator.moveView`: the view the selector names, moved to `file` into the block of `folder`. */
export interface MoveViewMutation {
  /** Existing destination views block. Any explicit folder must agree. */
  block?: BlockAddress;
  op: 'moveView';
  id: ViewSelector;
  /** Required unless block supplies the file. */
  file?: string;
  /** The destination block's folder; omitted keeps the current block's folder; `null` or `''`: a block without folder */
  folder?: string | null;
}

export interface AddViewRuleMutation {
  op: 'addViewRule';
  id: ViewSelector;
  rule: ViewRuleSpec;
  before?: ViewRuleAddress;
  into?: ViewRuleAddress;
}

export interface ReplaceViewRuleMutation {
  op: 'replaceViewRule';
  id: ViewSelector;
  address: ViewRuleAddress;
  rule: ViewRuleSpec;
}

export interface UpdateViewRuleMutation {
  op: 'updateViewRule';
  id: ViewSelector;
  address: ViewRuleAddress;
  patch: ViewRuleUpdatePatch;
}

export interface AddViewRuleItemMutation {
  op: 'addViewRuleItem';
  id: ViewSelector;
  rule: ViewRuleAddress;
  item: string;
  before?: RulePartAddress;
}

export interface UpdateViewRuleItemMutation {
  op: 'updateViewRuleItem';
  id: ViewSelector;
  address: ViewRuleItemAddress;
  patch: RuleItemPatch;
}

export interface RemoveViewRuleItemMutation {
  op: 'removeViewRuleItem';
  id: ViewSelector;
  address: ViewRuleItemAddress;
}

export interface AddViewRuleTargetMutation {
  op: 'addViewRuleTarget';
  id: ViewSelector;
  rule: ViewRuleAddress;
  target: string;
  before?: RulePartAddress;
}

export interface UpdateViewRuleTargetMutation {
  op: 'updateViewRuleTarget';
  id: ViewSelector;
  address: ViewRuleTargetAddress;
  target: string;
}

export interface RemoveViewRuleTargetMutation {
  op: 'removeViewRuleTarget';
  id: ViewSelector;
  address: ViewRuleTargetAddress;
}

export interface AddViewsBlockStyleTargetMutation {
  op: 'addViewsBlockStyleTarget';
  block: ViewsBlockAddress;
  style: ViewsBlockStyleAddress;
  target: string;
  before?: RulePartAddress;
}

export interface UpdateViewsBlockStyleTargetMutation {
  op: 'updateViewsBlockStyleTarget';
  block: ViewsBlockAddress;
  address: ViewsBlockStyleTargetAddress;
  target: string;
}

export interface RemoveViewsBlockStyleTargetMutation {
  op: 'removeViewsBlockStyleTarget';
  block: ViewsBlockAddress;
  address: ViewsBlockStyleTargetAddress;
}

export interface MoveViewRuleMutation {
  op: 'moveViewRule';
  id: ViewSelector;
  from: ViewRuleAddress;
  to: number[];
}

export interface RemoveViewRuleMutation {
  op: 'removeViewRule';
  id: ViewSelector;
  address: ViewRuleAddress;
}

/** `LikeC4Mutator.updateViewsBlock`: `null` or `''` removes the folder. */
export interface UpdateViewsBlockMutation {
  op: 'updateViewsBlock';
  block: ViewsBlockAddress;
  folder?: string | null;
}

export interface AddViewsBlockStyleMutation {
  op: 'addViewsBlockStyle';
  block: ViewsBlockAddress;
  /** A `style` or `globalStyle` rule */
  rule: ViewRuleSpec;
  before?: ViewsBlockStyleAddress;
}

export interface UpdateViewsBlockStyleMutation {
  op: 'updateViewsBlockStyle';
  block: ViewsBlockAddress;
  address: ViewsBlockStyleAddress;
  patch: ViewRulePatch;
}

export interface RemoveViewsBlockStyleMutation {
  op: 'removeViewsBlockStyle';
  block: ViewsBlockAddress;
  address: ViewsBlockStyleAddress;
}

export interface AddGlobalPredicateGroupMutation {
  op: 'addGlobalPredicateGroup';
  name: string;
  /** `include` / `exclude` rules */
  predicates: ViewRuleText[];
  file?: string;
  block?: BlockAddress;
}

export interface AddGlobalDynamicPredicateGroupMutation {
  op: 'addGlobalDynamicPredicateGroup';
  name: string;
  /** `include` rules */
  predicates: ViewRuleText[];
  file?: string;
  block?: BlockAddress;
}

export interface AddGlobalStyleMutation {
  op: 'addGlobalStyle';
  name: string;
  targets: string;
  style?: ElementStyle;
  notation?: TextInput;
  file?: string;
  block?: BlockAddress;
}

export interface AddGlobalStyleGroupMutation {
  op: 'addGlobalStyleGroup';
  name: string;
  /** `style` rules */
  styles: StyleRuleSpec[];
  file?: string;
  block?: BlockAddress;
}

export interface UpdateGlobalStyleMutation {
  op: 'updateGlobalStyle';
  name: string;
  patch: GlobalStylePatch;
}

export interface AddGlobalRuleMutation {
  op: 'addGlobalRule';
  type: GlobalType;
  name: string;
  rule: ViewRuleSpec;
  before?: GlobalRuleAddress;
}

/** `LikeC4Mutator.updateGlobalRule`: a whole predicate in a predicate group, a `style` patch in a style group. */
export interface UpdateGlobalRuleMutation {
  op: 'updateGlobalRule';
  type: GlobalType;
  name: string;
  address: GlobalRuleAddress;
  rule: ViewRuleText | ViewRulePatch;
}

export interface RemoveGlobalRuleMutation {
  op: 'removeGlobalRule';
  type: GlobalType;
  name: string;
  address: GlobalRuleAddress;
}

export interface AddGlobalRuleItemMutation {
  op: 'addGlobalRuleItem';
  type: GlobalType;
  name: string;
  rule: GlobalRuleAddress;
  item: string;
  before?: RulePartAddress;
}

export interface UpdateGlobalRuleItemMutation {
  op: 'updateGlobalRuleItem';
  type: GlobalType;
  name: string;
  address: GlobalRuleItemAddress;
  patch: RuleItemPatch;
}

export interface RemoveGlobalRuleItemMutation {
  op: 'removeGlobalRuleItem';
  type: GlobalType;
  name: string;
  address: GlobalRuleItemAddress;
}

export interface AddGlobalTargetMutation {
  op: 'addGlobalTarget';
  type: GlobalType;
  name: string;
  at: GlobalTargetListAddress;
  target: string;
  before?: RulePartAddress;
}

export interface UpdateGlobalTargetMutation {
  op: 'updateGlobalTarget';
  type: GlobalType;
  name: string;
  address: GlobalTargetAddress;
  target: string;
}

export interface RemoveGlobalTargetMutation {
  op: 'removeGlobalTarget';
  type: GlobalType;
  name: string;
  address: GlobalTargetAddress;
}

/** `LikeC4Mutator.renameGlobal`: the definition and every reference resolving to it. */
export interface RenameGlobalMutation {
  op: 'renameGlobal';
  type: GlobalType;
  name: string;
  newName: string;
}

export interface RemoveGlobalMutation {
  op: 'removeGlobal';
  type: GlobalType;
  name: string;
  /** Remove the referring rules and shared styles instead of rejecting (D183) */
  cascade?: boolean;
}

export interface RemoveViewMutation {
  op: 'removeView';
  id: ViewSelector;
  /** Remove the referring constructs instead of rejecting (lc4m-15.30 FR-001) */
  cascade?: boolean;
}

export interface AddViewFlowMutation {
  op: 'addViewFlow';
  id: ViewSelector;
  path: number[];
  flow: ViewAuthoredFlowSpec;
}

export interface AddViewFlowPartMutation {
  op: 'addViewFlowPart';
  id: ViewSelector;
  path: number[];
  part: ViewAuthoredFlowPartSpec;
}

export interface UpdateViewFlowMutation {
  op: 'updateViewFlow';
  id: ViewSelector;
  address: ViewFlowAddress;
  patch: ViewFlowTitlePatch;
}

export interface UpdateViewFlowPartMutation {
  op: 'updateViewFlowPart';
  id: ViewSelector;
  address: ViewFlowAddress;
  patch: ViewFlowTitlePatch;
}

export interface RemoveViewFlowPartMutation {
  op: 'removeViewFlowPart';
  id: ViewSelector;
  address: ViewFlowAddress;
}

export interface MoveViewFlowPartMutation {
  op: 'moveViewFlowPart';
  id: ViewSelector;
  from: ViewFlowAddress;
  to: number[];
}

export interface AddViewStepMutation {
  op: 'addViewStep';
  id: ViewSelector;
  step: ViewStepSpec;
  path?: number[];
}

export interface AddViewChainMutation {
  op: 'addViewChain';
  id: ViewSelector;
  chain: ViewChainSpec;
  path?: number[];
}

export interface AddViewChainSegmentMutation {
  op: 'addViewChainSegment';
  id: ViewSelector;
  address: ViewChainAddress;
  at: number;
  segment: ViewChainFirstSegmentSpec | ViewChainSegmentSpec;
}

export interface RemoveViewChainSegmentMutation {
  op: 'removeViewChainSegment';
  id: ViewSelector;
  address: ViewChainSegmentAddress;
}

export interface UpdateViewStepMutation {
  op: 'updateViewStep';
  id: ViewSelector;
  address: ViewStepAddress;
  patch: ViewStepPatch;
}

export interface MoveViewStepMutation {
  op: 'moveViewStep';
  id: ViewSelector;
  from: ViewStepAddress;
  to: number[];
}

export interface RemoveViewStepMutation {
  op: 'removeViewStep';
  id: ViewSelector;
  address: ViewStepAddress;
}

export interface AddViewParallelMutation {
  op: 'addViewParallel';
  id: ViewSelector;
  path?: number[];
  statements?: number[][];
  steps?: ViewStepSpec[];
}

export interface UpdateElementMutation {
  op: 'updateElement';
  fqn: string;
  kind?: string;
  declarationForm?: DeclarationForm;
  textPlacement?: UpdateElementTextPlacement;
  title?: TextInput | null;
  summary?: TextInput | null;
  description?: TextInput | null;
  technology?: TextInput | null;
  tags?: string[];
  links?: LinkSpec[];
  style?: ElementStylePatch;
  metadata?: MetadataPatch;
  bodyIcon?: string | null;
}

/** The 1-based start `{ file, line, column }` of a relationship's declaration, as an ambiguity error prints it. */
export interface RelationshipPositionSpec {
  file: string;
  line: number;
  column: number;
}

export interface UpdateRelationshipMutation {
  op: 'updateRelationship';
  source: string;
  target: string;
  matchKind?: string;
  matchTitle?: string;
  matchBidirectional?: boolean;
  /** Refers to the sources after the preceding mutations (D102) */
  position?: RelationshipPositionSpec;
  identity?: RelationshipIdentityPatch;
  navigateTo?: string | null;
  label?: TextInput | null;
  description?: TextInput | null;
  technology?: TextInput | null;
  tags?: string[];
  links?: LinkSpec[];
  metadata?: MetadataPatch;
  style?: RelationshipStylePatch;
}

export interface RemoveElementMutation {
  op: 'removeElement';
  fqn: string;
  /** Remove the referring constructs instead of rejecting (lc4m-15.30 FR-001) */
  cascade?: boolean;
}

/** `addElementExtend` (lc4m-15.30 US-10): the library's `addElementExtend(fqn, { file, … })`. */
export interface AddElementExtendMutation {
  op: 'addElementExtend';
  fqn: string;
  file?: string;
  block?: BlockAddress;
  tags?: string[];
  links?: LinkSpec[];
  metadata?: MetadataInput;
}

/** `addRelationshipExtend` (lc4m-15.30 US-10): the selector of `updateRelationship`, then the block's file and contributions. */
export interface AddRelationshipExtendMutation {
  op: 'addRelationshipExtend';
  source: string;
  target: string;
  matchKind?: string;
  matchTitle?: string;
  matchBidirectional?: boolean;
  /** Refers to the sources after the preceding mutations (D102) */
  position?: RelationshipPositionSpec;
  file?: string;
  block?: BlockAddress;
  kindForm?: 'bracket' | 'dot';
  tags?: string[];
  links?: LinkSpec[];
  metadata?: MetadataInput;
  shared?: boolean;
}

export type UpdateElementExtendMutation = { op: 'updateElementExtend' } & ElementExtendSelector & ExtendContributionPatch;
export type RemoveElementExtendMutation = { op: 'removeElementExtend' } & ElementExtendSelector;
export type UpdateRelationshipExtendMutation = { op: 'updateRelationshipExtend' } & RelationshipExtendSelector & ExtendContributionPatch;
export type RemoveRelationshipExtendMutation = { op: 'removeRelationshipExtend' } & RelationshipExtendSelector;

/** A kind type of the specification writes (lc4m-15.30 US-6). */
export type KindTypeName = 'element' | 'relationship' | 'deploymentNode';

/** `addKind` (lc4m-15.30 US-6): the library's `addKind(type, name, { file, … })`. */
export interface AddKindMutation {
  op: 'addKind';
  type: KindTypeName;
  name: string;
  file?: string;
  block?: BlockAddress;
  title?: TextInput;
  /** Element and deployment node kinds only */
  summary?: TextInput;
  description?: TextInput;
  technology?: TextInput;
  tags?: string[];
  links?: LinkSpec[];
  notation?: TextInput;
  style?: AddKindOpts['style'];
  multiple?: boolean;
}

/** `updateKind` (lc4m-15.30 US-6): the library's `updateKind(type, name, patch)`; `null` removes a string. */
export interface UpdateKindMutation {
  op: 'updateKind';
  type: KindTypeName;
  name: string;
  title?: TextInput | null;
  summary?: TextInput | null;
  description?: TextInput | null;
  technology?: TextInput | null;
  tags?: string[];
  links?: LinkSpec[];
  notation?: TextInput | null;
  style?: UpdateKindPatch['style'];
  multiple?: boolean | null;
}

/** The library's `addTag(name, { file, color })`. */
export interface AddTagMutation {
  op: 'addTag';
  name: string;
  file?: string;
  block?: BlockAddress;
  color?: string;
}

export interface UpdateTagMutation {
  op: 'updateTag';
  name: string;
  color: string | null;
}

export interface AddColorMutation {
  op: 'addColor';
  name: string;
  value: string;
  file?: string;
  block?: BlockAddress;
}

export interface UpdateColorMutation {
  op: 'updateColor';
  name: string;
  value: string;
}

export interface RenameColorMutation {
  op: 'renameColor';
  name: string;
  newName: string;
}

export interface RemoveColorMutation {
  op: 'removeColor';
  name: string;
  replacement?: string;
  cascade?: boolean;
}

/** `renameKind` (lc4m-15.30 US-7): the library's `renameKind(type, name, newName)`. */
export interface RenameKindMutation {
  op: 'renameKind';
  type: KindTypeName;
  name: string;
  newName: string;
}

/** `removeKind` (lc4m-15.30 US-7): the library's `removeKind(type, name)`. */
export interface RemoveKindMutation {
  op: 'removeKind';
  type: KindTypeName;
  name: string;
}

/** `renameTag` (lc4m-15.30 US-7): the library's `renameTag(name, newName)`; names without `#`. */
export interface RenameTagMutation {
  op: 'renameTag';
  name: string;
  newName: string;
}

/** `removeTag` (lc4m-15.30 US-7): the library's `removeTag(name)`; the name without `#`. */
export interface RemoveTagMutation {
  op: 'removeTag';
  name: string;
}

/** `renameElement` (lc4m-15.30 US-3): the library's `renameElement(fqn, newName)`. */
export interface RenameElementMutation {
  op: 'renameElement';
  fqn: string;
  newName: string;
}

/** `moveElement` (lc4m-15.30 US-3): the library's `moveElement(fqn, { parent, file })`. */
export interface MoveElementMutation {
  op: 'moveElement';
  block?: BlockAddress;
  fqn: string;
  /** The new parent's FQN, or `null` for the top level of a `model` block */
  parent: string | null;
  /** With `parent: null`: the loaded file to move to; the element's current file when absent */
  file?: string;
  extend?: ExtendAddress;
}

export interface RemoveRelationshipMutation {
  op: 'removeRelationship';
  source: string;
  target: string;
  matchKind?: string;
  matchTitle?: string;
  matchBidirectional?: boolean;
  /** Refers to the sources after the preceding mutations (D102) */
  position?: RelationshipPositionSpec;
}

/** `addDeploymentNode`: a root node without `parent`, else a child of `parent`. */
export interface AddDeploymentNodeMutation {
  op: 'addDeploymentNode';
  block?: BlockAddress;
  parent?: string;
  name: string;
  kind: string;
  declarationForm?: DeclarationForm;
  title?: TextInput;
  summary?: TextInput;
  description?: TextInput;
  technology?: TextInput;
  tags?: string[];
  links?: LinkSpec[];
  style?: ElementStyle;
  metadata?: MetadataInput;
  file?: string;
  extend?: ExtendAddress;
}

export interface UpdateDeploymentNodeMutation {
  op: 'updateDeploymentNode';
  id: string;
  kind?: string;
  declarationForm?: DeclarationForm;
  title?: TextInput | null;
  summary?: TextInput | null;
  description?: TextInput | null;
  technology?: TextInput | null;
  tags?: string[];
  links?: LinkSpec[];
  style?: ElementStylePatch;
  metadata?: MetadataPatch;
}

export interface RenameDeploymentNodeMutation {
  op: 'renameDeploymentNode';
  id: string;
  newName: string;
}

export type RenameDeploymentInstanceMutation = Omit<RenameDeploymentNodeMutation, 'op'> & { op: 'renameDeploymentInstance' };

export type MoveDeploymentNodeMutation = MoveDeploymentNodeTarget & { op: 'moveDeploymentNode'; id: string };
export type MoveDeploymentInstanceMutation = MoveDeploymentInstanceTarget & { op: 'moveDeploymentInstance'; id: string };

export interface RemoveDeploymentNodeMutation {
  op: 'removeDeploymentNode';
  id: string;
  /** Remove the referring constructs instead of rejecting (lc4m-15.30 FR-001) */
  cascade?: boolean;
}

/** `addDeploymentInstance`: an instance of `element` in node `node`. */
export interface AddDeploymentInstanceMutation {
  op: 'addDeploymentInstance';
  node: string;
  element: string;
  extend?: ExtendAddress;
  name?: string;
  title?: TextInput;
  summary?: TextInput;
  description?: TextInput;
  technology?: TextInput;
  tags?: string[];
  links?: LinkSpec[];
  style?: ElementStyle;
  metadata?: MetadataInput;
}

export interface UpdateDeploymentInstanceMutation {
  op: 'updateDeploymentInstance';
  id: string;
  title?: TextInput | null;
  summary?: TextInput | null;
  description?: TextInput | null;
  technology?: TextInput | null;
  tags?: string[];
  links?: LinkSpec[];
  style?: ElementStylePatch;
  metadata?: MetadataPatch;
}

export interface RemoveDeploymentInstanceMutation {
  op: 'removeDeploymentInstance';
  id: string;
  /** Remove the referring constructs instead of rejecting (lc4m-15.30 FR-001) */
  cascade?: boolean;
}

export interface AddDeploymentRelationshipMutation {
  op: 'addDeploymentRelationship';
  block?: BlockAddress;
  source: DeploymentEndpoint;
  target: DeploymentEndpoint;
  extend?: DeploymentExtendSelector;
  placement?: 'top' | 'nested';
  kind?: string;
  kindForm?: 'bracket' | 'dot';
  bidirectional?: boolean;
  title?: TextInput;
  description?: TextInput;
  technology?: TextInput;
  tags?: string[];
  links?: LinkSpec[];
  metadata?: MetadataInput;
  style?: RelationshipStyle;
  file?: string;
}

/**
 * `updateDeploymentRelationship`: the selector is `source`, `target` and
 * the optional `matchKind` / `matchTitle` (the library's selector `kind` /
 * `title`, renamed as in `updateRelationship` because `title` is also a
 * patch field); the rest is the patch.
 */
export interface UpdateDeploymentRelationshipMutation {
  op: 'updateDeploymentRelationship';
  source: DeploymentEndpoint;
  target: DeploymentEndpoint;
  matchKind?: string;
  matchTitle?: string;
  address?: DeploymentRelationshipSelector['address'];
  identity?: RelationshipIdentityPatch<DeploymentEndpoint>;
  title?: TextInput | null;
  description?: TextInput | null;
  technology?: TextInput | null;
  tags?: string[];
  links?: LinkSpec[];
  metadata?: MetadataPatch;
  style?: RelationshipStylePatch;
}

/** `removeDeploymentRelationship`: the selector of `updateDeploymentRelationship`. */
export interface RemoveDeploymentRelationshipMutation {
  op: 'removeDeploymentRelationship';
  source: DeploymentEndpoint;
  target: DeploymentEndpoint;
  matchKind?: string;
  matchTitle?: string;
  address?: DeploymentRelationshipSelector['address'];
}

/** `addDeploymentExtend`: an `extend <node>` block in `file`. */
export interface AddDeploymentExtendMutation {
  op: 'addDeploymentExtend';
  node: string;
  file?: string;
  block?: BlockAddress;
  tags?: string[];
  links?: LinkSpec[];
  metadata?: MetadataInput;
}

export interface RemoveDeploymentExtendMutation {
  op: 'removeDeploymentExtend';
  node: string;
  file: string;
  occurrence?: number;
}

export type UpdateDeploymentExtendMutation = { op: 'updateDeploymentExtend' } & DeploymentExtendSelector & ExtendContributionPatch;
/** `editMetadataOccurrence(owner, edit)` (lc4m-15.79). */
export type EditMetadataOccurrenceMutation = { op: 'editMetadataOccurrence'; owner: MetadataOwner; edit: MetadataOccurrenceEdit };

export type Mutation =
  | { op: 'addBlock'; type: BlockType; file: string; folder?: string }
  | { op: 'removeBlock'; type: BlockType; block: BlockAddress }
  | ({ op: 'addImport' } & AddImportOptions)
  | ({ op: 'updateImport'; patch: ImportPatch } & UpdateImportSelector)
  | ({ op: 'removeImport' } & RemoveImportSelector)
  | ({ op: 'addLibraryIcon' } & AddLibraryIconOptions)
  | ({ op: 'removeLibraryIcon' } & RemoveLibraryIconSelector)
  | ({ op: 'renameLibraryIcon'; newName: string } & RenameLibraryIconSelector)
  | AddElementMutation
  | AddRelationshipMutation
  | AddViewMutation
  | UpdateElementMutation
  | UpdateRelationshipMutation
  | RemoveElementMutation
  | RenameElementMutation
  | MoveElementMutation
  | AddKindMutation
  | AddElementExtendMutation
  | AddRelationshipExtendMutation
  | UpdateElementExtendMutation
  | RemoveElementExtendMutation
  | UpdateRelationshipExtendMutation
  | RemoveRelationshipExtendMutation
  | UpdateKindMutation
  | AddTagMutation
  | UpdateTagMutation
  | AddColorMutation
  | UpdateColorMutation
  | RenameColorMutation
  | RemoveColorMutation
  | RenameKindMutation
  | RemoveKindMutation
  | RenameTagMutation
  | RemoveTagMutation
  | RemoveRelationshipMutation
  | AddDeploymentNodeMutation
  | UpdateDeploymentNodeMutation
  | RenameDeploymentNodeMutation
  | MoveDeploymentNodeMutation
  | RemoveDeploymentNodeMutation
  | AddDeploymentInstanceMutation
  | UpdateDeploymentInstanceMutation
  | RenameDeploymentInstanceMutation
  | MoveDeploymentInstanceMutation
  | RemoveDeploymentInstanceMutation
  | AddDeploymentRelationshipMutation
  | UpdateDeploymentRelationshipMutation
  | RemoveDeploymentRelationshipMutation
  | AddDeploymentExtendMutation
  | UpdateDeploymentExtendMutation
  | EditMetadataOccurrenceMutation
  | RemoveDeploymentExtendMutation
  | UpdateViewMutation
  | RenameViewMutation
  | MoveViewMutation
  | AddViewRuleMutation
  | ReplaceViewRuleMutation
  | UpdateViewRuleMutation
  | MoveViewRuleMutation
  | RemoveViewRuleMutation
  | UpdateViewsBlockMutation
  | AddViewsBlockStyleMutation
  | UpdateViewsBlockStyleMutation
  | RemoveViewsBlockStyleMutation
  | AddGlobalPredicateGroupMutation
  | AddGlobalDynamicPredicateGroupMutation
  | AddGlobalStyleMutation
  | AddGlobalStyleGroupMutation
  | UpdateGlobalStyleMutation
  | AddGlobalRuleMutation
  | UpdateGlobalRuleMutation
  | AddViewRuleItemMutation
  | UpdateViewRuleItemMutation
  | RemoveViewRuleItemMutation
  | AddGlobalRuleItemMutation
  | UpdateGlobalRuleItemMutation
  | RemoveGlobalRuleItemMutation
  | AddViewRuleTargetMutation
  | UpdateViewRuleTargetMutation
  | RemoveViewRuleTargetMutation
  | AddViewsBlockStyleTargetMutation
  | UpdateViewsBlockStyleTargetMutation
  | RemoveViewsBlockStyleTargetMutation
  | AddGlobalTargetMutation
  | UpdateGlobalTargetMutation
  | RemoveGlobalTargetMutation
  | RemoveGlobalRuleMutation
  | RenameGlobalMutation
  | RemoveGlobalMutation
  | RemoveViewMutation
  | AddViewFlowMutation
  | AddViewFlowPartMutation
  | UpdateViewFlowMutation
  | UpdateViewFlowPartMutation
  | RemoveViewFlowPartMutation
  | MoveViewFlowPartMutation
  | AddViewStepMutation
  | AddViewChainMutation
  | AddViewChainSegmentMutation
  | RemoveViewChainSegmentMutation
  | UpdateViewStepMutation
  | MoveViewStepMutation
  | RemoveViewStepMutation
  | AddViewParallelMutation;

export interface MutationsFile {
  mutations: Mutation[];
}

/** Thrown by {@link parseMutationsFile}; `path` locates the offending value. */
export class MutationsFileError extends Error {
  constructor(
    readonly path: string,
    /** The reason, without the path */
    readonly detail: string,
  ) {
    super(`${path}: ${detail}`);
    this.name = 'MutationsFileError';
  }
}

// ---------------------------------------------------------------------------
// Field checkers — each throws MutationsFileError naming the JSON path.
// ---------------------------------------------------------------------------

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describeValue(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return `a ${typeof value}`;
}

/**
 * Reject every key of `obj` that is not in `allowed`.  A misspelled field
 * (e.g. `tag` for `tags`) would otherwise be ignored and the mutation would
 * silently do less than asked.
 */
function rejectUnknownFields(
  obj: JsonObject,
  allowed: ReadonlyArray<string>,
  path: string,
  owner: string,
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      throw new MutationsFileError(
        path === '' ? key : `${path}.${key}`,
        `unknown field '${key}' for ${owner}; expected one of ${allowed.join(', ')}`,
      );
    }
  }
}

function requireString(obj: JsonObject, key: string, path: string): void {
  const value = obj[key];
  if (typeof value !== 'string' || value === '') {
    throw new MutationsFileError(
      `${path}.${key}`,
      value === undefined || value === ''
        ? 'required non-empty string is missing'
        : `expected a non-empty string, got ${describeValue(value)}`,
    );
  }
}

/** Whether `op` selects one existing view by its `id` (a view selector). */
function selectsView(op: Mutation['op']): boolean {
  const fields: Readonly<Record<string, FieldSpec>> = MUTATION_FIELDS[op];
  return fields.id?.kind === 'viewSelector';
}

/**
 * Check the view selector `id` of a mutation (P6): a non-empty view id, or a
 * well-formed unnamed view address, refused on `id`, `id.file` or
 * `id.occurrence`.
 */
function requireViewSelector(obj: JsonObject, op: Mutation['op'], path: string): void {
  const value = obj.id;
  if (value === undefined || typeof value === 'string') {
    requireString(obj, 'id', path);
    return;
  }
  formChecks(op, path, () => checkViewSelector(value, 'id'));
}

function optionalString(obj: JsonObject, key: string, path: string): void {
  const value = obj[key];
  if (value !== undefined && typeof value !== 'string') {
    throw new MutationsFileError(
      `${path}.${key}`,
      `expected a string, got ${describeValue(value)}`,
    );
  }
}

function optionalText(obj: JsonObject, key: string, path: string, nullable = false): void {
  const value = obj[key];
  if (value === undefined || (nullable && value === null)) return;
  const at = `${path}.${key}`;
  try {
    readTextInput(value, at);
  } catch (error) {
    if (error instanceof InvalidWriteError) throw new MutationsFileError(at, error.detail);
    throw error;
  }
}

function optionalBoolean(obj: JsonObject, key: string, path: string): void {
  const value = obj[key];
  if (value !== undefined && typeof value !== 'boolean') {
    throw new MutationsFileError(
      `${path}.${key}`,
      `expected a boolean, got ${describeValue(value)}`,
    );
  }
}

const POSITION_FIELDS = ['file', 'line', 'column'] as const;

/** `position`, when present: `{ file, line, column }` with a non-empty file and 1-based integers. */
function optionalPosition(obj: JsonObject, path: string): void {
  const value = obj['position'];
  if (value === undefined) return;
  const positionPath = `${path}.position`;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new MutationsFileError(positionPath, `expected a position { file, line, column }, got ${describeValue(value)}`);
  }
  const position = value as JsonObject;
  rejectUnknownFields(position, POSITION_FIELDS, positionPath, 'a position');
  requireString(position, 'file', positionPath);
  for (const key of ['line', 'column'] as const) {
    const n = position[key];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) {
      throw new MutationsFileError(
        `${positionPath}.${key}`,
        n === undefined ? 'required 1-based integer is missing' : `expected a 1-based integer, got ${describeValue(n)}`,
      );
    }
  }
}

function optionalStringArray(obj: JsonObject, key: string, path: string): void {
  const value = obj[key];
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    throw new MutationsFileError(
      `${path}.${key}`,
      `expected an array of strings, got ${describeValue(value)}`,
    );
  }
  value.forEach((item, i) => {
    if (typeof item !== 'string') {
      throw new MutationsFileError(
        `${path}.${key}[${i}]`,
        `expected a string, got ${describeValue(item)}`,
      );
    }
  });
}

function optionalPositiveInteger(obj: JsonObject, key: string, path: string): void {
  const value = obj[key];
  if (value !== undefined && !(typeof value === 'number' && Number.isInteger(value) && value >= 1)) {
    throw new MutationsFileError(
      `${path}.${key}`,
      `expected a whole number from 1, got ${typeof value === 'number' ? value : describeValue(value)}`,
    );
  }
}

const ENDPOINT_FIELDS = ['id', 'element'] as const satisfies ReadonlyArray<keyof DeploymentEndpoint>;

/** A deployment relationship endpoint `{ id, element? }` at `obj[key]`. */
function requireEndpoint(obj: JsonObject, key: string, path: string): void {
  const value = obj[key];
  const endpointPath = `${path}.${key}`;
  if (!isObject(value)) {
    throw new MutationsFileError(
      endpointPath,
      value === undefined
        ? 'required endpoint { id, element? } is missing'
        : `expected an endpoint { id, element? }, got ${describeValue(value)}`,
    );
  }
  rejectUnknownFields(value, ENDPOINT_FIELDS, endpointPath, 'an endpoint');
  requireString(value, 'id', endpointPath);
  optionalString(value, 'element', endpointPath);
}

/**
 * The JSON path of a field named by an {@link InvalidWriteError} raised for a
 * mutation of `op` at `path`.  The library names fields after the options of
 * its calls; `apply` names the element of addElement `id` and puts the parts
 * of a step address under `address` / `from`. Deployment selector strings
 * are checked under `matchKind` and `matchTitle` at decoding.
 */
export function mutationFieldPath(op: Mutation['op'], path: string, field: string): string {
  let jsonField = field;
  if (op === 'addElement' && (field === 'name' || field.startsWith('name.'))) jsonField = `id${field.slice(4)}`;
  // The step writers name the parts of their own step address alone.
  if ((op === 'updateViewStep' || op === 'removeViewStep' || op === 'removeViewChainSegment') &&
      ['path', 'segment', 'text'].includes(field)) jsonField = `address.${field}`;
  if ((op === 'updateViewFlow' || op === 'updateViewFlowPart' || op === 'removeViewFlowPart') &&
      (field === 'path' || field === 'text')) jsonField = `address.${field}`;
  if (op === 'addViewChainSegment' && (field === 'path' || field === 'text')) jsonField = `address.${field}`;
  if (op === 'moveViewStep' && ['segment', 'text'].includes(field)) jsonField = `from.${field}`;
  if (op === 'moveViewFlowPart' && (field === 'path' || field === 'text')) jsonField = `from.${field}`;
  return `${path}.${jsonField}`;
}

/**
 * Run the library's value checks that need no loaded files (identifier and
 * reference form, style values, include rules, the link URLs of every
 * operation that accepts links), reporting a violation with its
 * JSON path.  Checks that depend on the loaded files (declared tags and kinds,
 * duplicate names, resolved endpoints) run when the mutation is applied.
 */
function formChecks(op: Mutation['op'], path: string, run: () => void): void {
  try {
    run();
  } catch (err) {
    // An occurrence refusal names its stable reason, as when the operation runs (lc4m-15.79).
    if (err instanceof MetadataOccurrenceError) throw new MutationsFileError(mutationFieldPath(op, path, err.field), `[${err.reason}] ${err.detail}`);
    if (err instanceof InvalidWriteError) throw new MutationsFileError(mutationFieldPath(op, path, err.field), err.detail);
    throw err;
  }
}

const LINK_FIELDS = ['url', 'label'] as const;

function optionalLinks(obj: JsonObject, path: string): void {
  const value = obj.links;
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    throw new MutationsFileError(
      `${path}.links`,
      `expected an array of { url, label? } objects, got ${describeValue(value)}`,
    );
  }
  value.forEach((link, i) => {
    const linkPath = `${path}.links[${i}]`;
    if (!isObject(link)) {
      throw new MutationsFileError(
        linkPath,
        `expected a { url, label? } object, got ${describeValue(link)}`,
      );
    }
    rejectUnknownFields(link, LINK_FIELDS, linkPath, 'a link');
    requireString(link, 'url', linkPath);
    optionalString(link, 'label', linkPath);
  });
}

function optionalMetadata(obj: JsonObject, path: string, allowUnset: boolean): void {
  formChecks(obj.op as Mutation['op'], path, () => checkMetadata(obj.metadata, allowUnset));
}

const ELEMENT_STYLE_STRING_KEYS = [
  'shape',
  'color',
  'icon',
  'opacity',
  'border',
  'size',
  'sizing',
  'padding',
  'textSize',
  'iconPosition',
  'iconColor',
  'iconSize',
] as const;

const RELATIONSHIP_STYLE_STRING_KEYS = ['line', 'color', 'head', 'tail'] as const;

function optionalStyle(obj: JsonObject, path: string, target: 'element' | 'relationship', nullableFields = false): void {
  const value = obj.style;
  if (value === undefined) return;
  const stylePath = `${path}.style`;
  if (!isObject(value)) throw new MutationsFileError(stylePath, `expected an object, got ${describeValue(value)}`);
  const strings = target === 'element' ? ELEMENT_STYLE_STRING_KEYS : RELATIONSHIP_STYLE_STRING_KEYS;
  rejectUnknownFields(value, target === 'element' ? [...strings, 'multiple'] : strings, stylePath,
    `a ${target} style${nullableFields ? ' patch' : ''}`);
  for (const key of strings) {
    if (nullableFields) optionalNullableString(value, key, stylePath);
    else optionalString(value, key, stylePath);
  }
  if (target === 'element' && !(nullableFields && value.multiple === null)) optionalBoolean(value, 'multiple', stylePath);
}

// ---------------------------------------------------------------------------
// View operations (US-12): addresses, rules, steps and patches.
// ---------------------------------------------------------------------------

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** A string or `null` (a removal) at `obj[key]`, when present. */
function optionalNullableString(obj: JsonObject, key: string, path: string): void {
  const value = obj[key];
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new MutationsFileError(`${path}.${key}`, `expected a string or null, got ${describeValue(value)}`);
  }
}

/** One of `values` at `obj[key]`, when present. */
function optionalEnum(obj: JsonObject, key: string, path: string, values: ReadonlyArray<string>): void {
  const value = obj[key];
  if (value !== undefined && !(typeof value === 'string' && values.includes(value))) {
    throw new MutationsFileError(
      `${path}.${key}`,
      `expected one of ${values.map((v) => `'${v}'`).join(', ')}, got ${typeof value === 'string' ? `'${value}'` : describeValue(value)}`,
    );
  }
}

/** A step path at `obj[key]`: a non-empty array of non-negative integers. */
function pathAt(obj: JsonObject, key: string, path: string, required: boolean): void {
  const value = obj[key];
  const at = `${path}.${key}`;
  if (value === undefined && !required) return;
  if (!Array.isArray(value) || value.length === 0) {
    throw new MutationsFileError(
      at,
      value === undefined ? 'required path is missing' : `expected a path: a non-empty array of non-negative integers, got ${describeValue(value)}`,
    );
  }
  value.forEach((item, i) => {
    if (!isIndex(item)) {
      throw new MutationsFileError(`${at}[${i}]`, `expected a non-negative integer, got ${typeof item === 'number' ? item : describeValue(item)}`);
    }
  });
}

/** The object at `obj[key]`; a missing one only when not required. */
function objectAt(obj: JsonObject, key: string, path: string, shape: string, required: boolean): JsonObject | undefined {
  const value = obj[key];
  if (value === undefined && !required) return undefined;
  if (!isObject(value)) {
    throw new MutationsFileError(
      `${path}.${key}`,
      value === undefined ? `required ${shape} is missing` : `expected ${shape}, got ${describeValue(value)}`,
    );
  }
  return value;
}

function occurrenceSelector(m: JsonObject, path: string, op: 'removeImport' | 'removeLibraryIcon' | 'renameLibraryIcon'): void {
  const kind: SourceAddress['kind'] = op === 'removeImport' ? 'import' : 'icon';
  if (m.address === undefined) {
    if (kind === 'import') requireString(m, 'project', path);
    requireString(m, 'name', path);
    optionalString(m, 'file', path);
    return;
  }
  const at = `${path}.address`;
  if (m.project !== undefined || m.name !== undefined || m.file !== undefined) {
    throw new MutationsFileError(at, 'supply an address or a name selector');
  }
  formChecks(op, path, () => checkSourceAddressShape(m.address, 'address', kind));
}

const PREDICATE_RULE_FIELDS = ['kind', 'expression'] as const satisfies ReadonlyArray<keyof ViewRuleText>;
const RULE_ADDRESS_FIELDS = ['index', 'path', 'text'] as const satisfies ReadonlyArray<keyof ViewRuleAddress>;
const BLOCK_ADDRESS_FIELDS = ['file', 'index'] as const satisfies ReadonlyArray<keyof ViewsBlockAddress>;
const BLOCK_STYLE_ADDRESS_FIELDS = ['index', 'text'] as const satisfies ReadonlyArray<keyof ViewsBlockStyleAddress>;
const GLOBAL_STYLE_PATCH_FIELDS = ['targets', 'style', 'notation'] as const satisfies ReadonlyArray<keyof GlobalStylePatch>;
const GLOBAL_TYPES = ['predicateGroup', 'dynamicPredicateGroup', 'style', 'styleGroup'] as const satisfies readonly GlobalType[];

/** The fields of a rule of each kind a write takes (D177; `autoLayout` is written with `updateView`). */
const RULE_SPEC_FIELDS: Readonly<Record<ViewRuleSpec['kind'], ReadonlyArray<string>>> = {
  include: PREDICATE_RULE_FIELDS,
  exclude: PREDICATE_RULE_FIELDS,
  style: ['kind', 'targets', 'style', 'notation'],
  group: ['kind', 'title', 'color', 'border', 'opacity', 'rules'],
  rank: ['kind', 'value', 'targets'],
  includeAncestors: ['kind', 'value'],
  globalPredicate: ['kind', 'name'],
  globalStyle: ['kind', 'name'],
};

const RANK_VALUES = ['same', 'min', 'max', 'source', 'sink'] as const;
const STEP_ADDRESS_FIELDS = ['path', 'segment', 'text'] as const satisfies ReadonlyArray<keyof ViewStepAddress>;

/** A rule (a {@link ViewRuleSpec}) at `obj[key]` (required). */
function requireRule(obj: JsonObject, key: string, path: string): void {
  objectAt(obj, key, path, 'a rule { kind, … }', true);
  checkRuleSpecObject(obj[key], `${path}.${key}`);
}

/** A list of rules at `obj[key]` (required), each of the form {@link checkRuleSpecObject} checks. */
function requireRuleList(obj: JsonObject, key: string, path: string): void {
  const rules = obj[key];
  if (!Array.isArray(rules)) {
    throw new MutationsFileError(`${path}.${key}`, rules === undefined ? `required ${key} is missing` : `expected an array of rules, got ${describeValue(rules)}`);
  }
  rules.forEach((rule, i) => checkRuleSpecObject(rule, `${path}.${key}[${i}]`));
}

/**
 * The form of a rule (a {@link ViewRuleSpec}) at `at`: a kind a write takes,
 * only the fields of that kind, each of its type; a group's rules
 * recursively.  What the rule means at its place is the library's check.
 */
function checkRuleSpecObject(rule: unknown, at: string): void {
  if (!isObject(rule)) throw new MutationsFileError(at, `expected a rule { kind, … }, got ${describeValue(rule)}`);
  const kinds = Object.keys(RULE_SPEC_FIELDS);
  if (rule.kind === 'autoLayout') {
    throw new MutationsFileError(`${at}.kind`, "'autoLayout' is written with updateView (its autoLayout field), not as a rule");
  }
  if (typeof rule.kind !== 'string' || !kinds.includes(rule.kind)) {
    throw new MutationsFileError(
      `${at}.kind`,
      rule.kind === undefined
        ? 'required rule kind is missing'
        : `expected one of ${kinds.map((k) => `'${k}'`).join(', ')}, got ${typeof rule.kind === 'string' ? `'${rule.kind}'` : describeValue(rule.kind)}`,
    );
  }
  const kind = rule.kind as ViewRuleSpec['kind'];
  rejectUnknownFields(rule, RULE_SPEC_FIELDS[kind], at, `a ${kind} rule`);
  const requiredText = (field: string): void => {
    if (typeof rule[field] !== 'string') {
      throw new MutationsFileError(
        `${at}.${field}`,
        rule[field] === undefined ? `required rule ${field} is missing` : `expected a string, got ${describeValue(rule[field])}`,
      );
    }
  };
  switch (kind) {
    case 'include':
    case 'exclude':
      requiredText('expression');
      return;
    case 'style':
      requiredText('targets');
      optionalStyle(rule, at, 'element');
      optionalText(rule, 'notation', at);
      return;
    case 'group': {
      for (const field of ['title', 'color', 'border', 'opacity']) optionalString(rule, field, at);
      const rules = rule.rules;
      if (rules === undefined) return;
      if (!Array.isArray(rules)) throw new MutationsFileError(`${at}.rules`, `expected an array of rules, got ${describeValue(rules)}`);
      rules.forEach((nested, i) => checkRuleSpecObject(nested, `${at}.rules[${i}]`));
      return;
    }
    case 'rank':
      requiredText('targets');
      optionalEnum(rule, 'value', at, RANK_VALUES);
      return;
    case 'includeAncestors':
      if (typeof rule.value !== 'boolean') {
        throw new MutationsFileError(
          `${at}.value`,
          rule.value === undefined ? 'required rule value is missing' : `expected a boolean, got ${describeValue(rule.value)}`,
        );
      }
      return;
    case 'globalPredicate':
    case 'globalStyle':
      requireString(rule, 'name', at);
      return;
  }
}

/** The fields of a patch of each rule kind (D187). */
const RULE_PATCH_FIELDS: Readonly<Record<ViewRulePatch['kind'], ReadonlyArray<string>>> = {
  style: ['kind', 'targets', 'style', 'notation'],
  group: ['kind', 'title', 'color', 'border', 'opacity'],
  rank: ['kind', 'value', 'targets'],
  includeAncestors: ['kind', 'value'],
  globalPredicate: ['kind', 'name'],
  globalStyle: ['kind', 'name'],
};

/**
 * The fields of a patch of each rule kind `updateViewRule` takes: those of
 * {@link RULE_PATCH_FIELDS} and the `autoLayout` kind (lc4m-64 US-7), which
 * the other rule updates do not take.
 */
const VIEW_RULE_PATCH_FIELDS: Readonly<Record<ViewRuleUpdatePatch['kind'], ReadonlyArray<string>>> = {
  ...RULE_PATCH_FIELDS,
  autoLayout: ['kind', 'direction', 'rankSep', 'nodeSep', 'routing'],
};

/**
 * A rule patch at `obj[key]` (required): a kind of `fields` — the kinds
 * the operation takes — only the fields of that kind, each of its type
 * (`null` where it removes).
 */
function requireRulePatch(
  obj: JsonObject,
  key: string,
  path: string,
  fields: Readonly<Partial<Record<ViewRuleUpdatePatch['kind'], ReadonlyArray<string>>>> = RULE_PATCH_FIELDS,
): void {
  const patch = objectAt(obj, key, path, 'a rule patch { kind, … }', true)!;
  const at = `${path}.${key}`;
  const kinds = Object.keys(fields);
  if (typeof patch.kind !== 'string' || !kinds.includes(patch.kind)) {
    throw new MutationsFileError(
      `${at}.kind`,
      patch.kind === undefined
        ? 'required patch kind is missing'
        : `expected one of ${kinds.map((k) => `'${k}'`).join(', ')}, got ${typeof patch.kind === 'string' ? `'${patch.kind}'` : describeValue(patch.kind)}`,
    );
  }
  const kind = patch.kind as ViewRuleUpdatePatch['kind'];
  rejectUnknownFields(patch, fields[kind]!, at, `a patch of a ${kind} rule`);
  switch (kind) {
    case 'style': {
      optionalString(patch, 'targets', at);
      optionalText(patch, 'notation', at, true);
      optionalStyle(patch, at, 'element', true);
      return;
    }
    case 'group':
      for (const field of ['title', 'color', 'border', 'opacity']) optionalNullableString(patch, field, at);
      return;
    case 'rank':
      optionalString(patch, 'targets', at);
      if (patch.value !== null) optionalEnum(patch, 'value', at, RANK_VALUES);
      return;
    case 'includeAncestors':
      if (typeof patch.value !== 'boolean') {
        throw new MutationsFileError(
          `${at}.value`,
          patch.value === undefined ? 'required patch value is missing' : `expected a boolean, got ${describeValue(patch.value)}`,
        );
      }
      return;
    case 'globalPredicate':
    case 'globalStyle':
      requireString(patch, 'name', at);
      return;
    case 'autoLayout':
      // Checked by `autoLayoutPatchShape` in the `updateViewRule` case.
      return;
  }
}

/** A rule address `{ index?, path?, text? }` at `obj[key]`: an index or a path (or both). */
function ruleAddressAt(obj: JsonObject, key: string, path: string, required: boolean): void {
  const address = objectAt(obj, key, path, 'a rule address { index?, path?, text? }', required);
  if (!address) return;
  const at = `${path}.${key}`;
  rejectUnknownFields(address, RULE_ADDRESS_FIELDS, at, 'a rule address');
  if (address.index === undefined && address.path === undefined) {
    throw new MutationsFileError(`${at}.index`, 'required rule index or path is missing');
  }
  if (address.index !== undefined && !isIndex(address.index)) {
    throw new MutationsFileError(
      `${at}.index`,
      `expected a non-negative integer, got ${typeof address.index === 'number' ? address.index : describeValue(address.index)}`,
    );
  }
  pathAt(address, 'path', at, false);
  optionalString(address, 'text', at);
}

/** A `views` block address `{ file, index }` at `obj[key]` (required). */
function requireBlockAddress(obj: JsonObject, key: string, path: string): void {
  const address = objectAt(obj, key, path, 'a views block address { file, index }', true)!;
  const at = `${path}.${key}`;
  rejectUnknownFields(address, BLOCK_ADDRESS_FIELDS, at, 'a views block address');
  requireString(address, 'file', at);
  if (!isIndex(address.index)) {
    throw new MutationsFileError(
      `${at}.index`,
      address.index === undefined
        ? 'required views block index is missing'
        : `expected a non-negative integer, got ${typeof address.index === 'number' ? address.index : describeValue(address.index)}`,
    );
  }
}

/** An address `{ index, text? }` at `obj[key]` — of a shared style, or of a rule of a global group (`what`). */
function blockStyleAddressAt(obj: JsonObject, key: string, path: string, required: boolean, what = 'a shared style address'): void {
  const address = objectAt(obj, key, path, `${what} { index, text? }`, required);
  if (!address) return;
  const at = `${path}.${key}`;
  rejectUnknownFields(address, BLOCK_STYLE_ADDRESS_FIELDS, at, what);
  if (!isIndex(address.index)) {
    throw new MutationsFileError(
      `${at}.index`,
      address.index === undefined
        ? 'required index is missing'
        : `expected a non-negative integer, got ${typeof address.index === 'number' ? address.index : describeValue(address.index)}`,
    );
  }
  optionalString(address, 'text', at);
}

/** A step address `{ path, segment?, text? }` at `obj[key]` (required). */
function requireStepAddress(obj: JsonObject, key: string, path: string, requireSegment = false): void {
  const address = objectAt(obj, key, path, 'a step address { path, segment?, text? }', true)!;
  const at = `${path}.${key}`;
  rejectUnknownFields(address, STEP_ADDRESS_FIELDS, at, 'a step address');
  pathAt(address, 'path', at, true);
  if ((requireSegment || address.segment !== undefined) && !isIndex(address.segment)) {
    throw new MutationsFileError(
      `${at}.segment`,
      `expected a non-negative integer, got ${typeof address.segment === 'number' ? address.segment : describeValue(address.segment)}`,
    );
  }
  optionalString(address, 'text', at);
}

function requireChainAddress(obj: JsonObject, path: string): void {
  const address = objectAt(obj, 'address', path, 'a chain address { path, text? }', true)!;
  const at = `${path}.address`;
  rejectUnknownFields(address, ['path', 'text'], at, 'a chain address');
  pathAt(address, 'path', at, true);
  optionalString(address, 'text', at);
}

/** The new steps at `obj.steps`: an array of step objects. */
function optionalSteps(obj: JsonObject, path: string): void {
  const value = obj.steps;
  if (value === undefined) return;
  if (!Array.isArray(value)) throw new MutationsFileError(`${path}.steps`, `expected an array of steps, got ${describeValue(value)}`);
  formChecks('addViewParallel', path, () => {
    value.forEach((step, i) => checkStructuredStep(step, `steps[${i}]`));
  });
}

/** The statements at `obj.statements`: an array of paths. */
function optionalStatements(obj: JsonObject, path: string): void {
  const value = obj.statements;
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    throw new MutationsFileError(`${path}.statements`, `expected an array of paths, got ${describeValue(value)}`);
  }
  value.forEach((item, i) => {
    const at = `${path}.statements[${i}]`;
    if (!Array.isArray(item) || item.length === 0) {
      throw new MutationsFileError(at, `expected a path: a non-empty array of non-negative integers, got ${describeValue(item)}`);
    }
    item.forEach((index, k) => {
      if (!isIndex(index)) {
        throw new MutationsFileError(`${at}[${k}]`, `expected a non-negative integer, got ${typeof index === 'number' ? index : describeValue(index)}`);
      }
    });
  });
}

const VIEW_TYPES: ReadonlyArray<AddViewMutation['type']> = ['element', 'dynamic', 'deployment'];

/**
 * How the value of an operation field is given on the command line:
 * - `string`: the flag's text, taken literally;
 * - `nullableString`: as `string`, plus an `--unset-<field>` flag passing `null`;
 * - `text`: literal text or a tagged JSON object from `--<field>-text`;
 * - `nullableText`: as `text`, plus an `--unset-<field>` flag passing `null`;
 * - `presenceBoolean`: a flag without a value, for a boolean that only matters when true;
 * - `valueBoolean`: `true` or `false`, for a boolean whose `false` differs from its absence;
 * - `nullableBoolean`: as `valueBoolean`, plus an `--unset-<field>` flag passing `null`;
 * - `number`: a number;
 * - `nullableNumber`: as `number`, plus an `--unset-<field>` flag passing `null`;
 * - `tags`: the identifier list `tags` — a JSON array of strings, or a comma-separated list;
 * - `viewSelector`: the view selector `id` — a view id, or an unnamed view address `{ file, occurrence }`
 *   (CLI: `--id` as a literal string, or `--view-address` as JSON);
 * - `unnamedViewId`: the `id` of a view creation — a view id, or `null` for an unnamed element view
 *   (CLI: `--id` as a literal string, or `--unnamed`);
 * - `json`: a JSON value (every other list, every object);
 * - `nullableJson`: an object that can also be cleared as a whole.
 */
export type FieldKind =
  | 'string' | 'nullableString' | 'text' | 'nullableText'
  | 'presenceBoolean' | 'valueBoolean' | 'nullableBoolean'
  | 'number' | 'nullableNumber' | 'tags' | 'viewSelector' | 'unnamedViewId' | 'json' | 'nullableJson';

/** A field of an operation: its value kind, and `required` when the operation cannot omit it. */
export interface FieldSpec {
  readonly kind: FieldKind;
  readonly required?: true;
}

/**
 * The kind of a field named `K` of type `T` (`undefined` removed).  It
 * depends on the name, not only on the type: a boolean is a `valueBoolean`
 * only where `false` differs from its absence (`matchBidirectional` and `multiple`) and a
 * `presenceBoolean` everywhere else, `tags` fits only the `string[]`
 * field named `tags` — every other array, `includes` among them, and every
 * object is `json` — and a `string | null` field named `id` is the
 * `unnamedViewId` of a view creation.
 */
type KindsFor<K, T> =
  [T] extends [string] ? 'string'
  : [T] extends [string | null] ? (K extends 'id' ? 'unnamedViewId' : 'nullableString')
  : [T] extends [TextInput] ? 'text'
  : [T] extends [TextInput | null] ? 'nullableText'
  : [T] extends [boolean] ? (K extends 'matchBidirectional' | 'multiple' ? 'valueBoolean' : 'presenceBoolean')
  : [T] extends [boolean | null] ? 'nullableBoolean'
  : [T] extends [number] ? 'number'
  : [T] extends [number | null] ? 'nullableNumber'
  : K extends 'tags' ? ([T] extends [string[]] ? ([string[]] extends [T] ? 'tags' : never) : never)
  : [T] extends [ViewSelector] ? ([ViewSelector] extends [T] ? 'viewSelector' : [T] extends [object] ? 'json' : never)
  : [T] extends [object] ? 'json'
  : [T] extends [object | null] ? 'nullableJson'
  : never;

/** The spec a field `K` of mutation `M` must have: a compatible kind, `required` exactly when `M` requires `K`. */
type FieldSpecFor<M, K extends keyof M> = { readonly kind: KindsFor<K, Exclude<M[K], undefined>> } & ({} extends Pick<M, K>
  ? { readonly required?: never }
  : { readonly required: true });

/** Every field but `op` of every operation, each with a spec fitting its type in the mutation interface. */
type OperationFieldTable = {
  readonly [Op in Mutation['op']]: {
    readonly [K in Exclude<keyof Extract<Mutation, { op: Op }>, 'op'>]-?: FieldSpecFor<Extract<Mutation, { op: Op }>, K>;
  };
};

const str = { kind: 'string' } as const;
const reqStr = { kind: 'string', required: true } as const;
const text = { kind: 'text' } as const;
const nullText = { kind: 'nullableText' } as const;
const nullBool = { kind: 'nullableBoolean' } as const;
const nullStr = { kind: 'nullableString' } as const;
const reqNullStr = { kind: 'nullableString', required: true } as const;
const presence = { kind: 'presenceBoolean' } as const;
const valueBool = { kind: 'valueBoolean' } as const;
const num = { kind: 'number' } as const;
const tagList = { kind: 'tags' } as const;
const json = { kind: 'json' } as const;
const reqView = { kind: 'viewSelector', required: true } as const;
const reqNewViewId = { kind: 'unnamedViewId', required: true } as const;
const reqJson = { kind: 'json', required: true } as const;

const relationshipExtendFields = {
  source: reqStr, target: reqStr, matchKind: str, matchTitle: str, matchBidirectional: valueBool,
  position: json, file: reqStr, occurrence: num, shared: presence,
};
const extendPatchFields = { tags: tagList, links: json, metadata: json };

/**
 * The fields of each operation, `op` aside, in the order `apply` lists them,
 * with their value kinds — the single source of the fields of `apply` and of
 * the operation commands.  The table is tied to the mutation interfaces at
 * compile time: a field missing from it or unknown to the interface, a kind
 * incompatible with the field's type (see {@link KindsFor}) and a `required`
 * mark that differs from the interface do not compile.
 */
export const MUTATION_FIELDS = {
  addImport: { project: reqStr, name: reqStr, file: str, form: str, into: json },
  updateImport: { project: str, name: str, file: str, address: json, patch: reqJson },
  removeImport: { project: str, name: str, file: str, address: json },
  addLibraryIcon: { name: reqStr, file: str },
  removeLibraryIcon: { name: str, file: str, address: json },
  renameLibraryIcon: { name: str, file: str, address: json, newName: reqStr },
  addElement: { block: json,
    parent: str,
    kind: reqStr,
    id: reqStr,
    declarationForm: str,
    textPlacement: json,
    title: text,
    file: str,
    extend: json,
    summary: text,
    description: text,
    technology: text,
    tags: tagList,
    links: json,
    style: json,
    bodyIcon: str,
    metadata: json,
  },
  updateElement: {
    fqn: reqStr,
    kind: str,
    declarationForm: str,
    textPlacement: json,
    title: nullText,
    summary: nullText,
    description: nullText,
    technology: nullText,
    tags: tagList,
    links: json,
    style: json,
    bodyIcon: nullStr,
    metadata: json,
  },
  removeElement: { fqn: reqStr, cascade: presence },
  renameElement: { fqn: reqStr, newName: reqStr },
  moveElement: { block: json, fqn: reqStr, parent: reqNullStr, file: str, extend: json },
  addKind: {
    block: json,
    type: reqStr,
    name: reqStr,
    file: str,
    title: text,
    summary: text,
    description: text,
    technology: text,
    tags: tagList,
    links: json,
    style: json,
    notation: text,
    multiple: valueBool,
  },
  updateKind: {
    type: reqStr,
    name: reqStr,
    title: nullText,
    summary: nullText,
    description: nullText,
    technology: nullText,
    tags: tagList,
    links: json,
    style: { kind: 'nullableJson' },
    notation: nullText,
    multiple: nullBool,
  },
  addTag: { name: reqStr, file: str, block: json, color: str },
  addBlock: { type: reqStr, file: reqStr, folder: str },
  removeBlock: { type: reqStr, block: reqJson },
  updateTag: { name: reqStr, color: reqNullStr },
  addColor: { name: reqStr, value: reqStr, file: str, block: json },
  updateColor: { name: reqStr, value: reqStr },
  renameColor: { name: reqStr, newName: reqStr },
  removeColor: { name: reqStr, replacement: str, cascade: presence },
  renameKind: { type: reqStr, name: reqStr, newName: reqStr },
  removeKind: { type: reqStr, name: reqStr },
  renameTag: { name: reqStr, newName: reqStr },
  removeTag: { name: reqStr },
  addElementExtend: { fqn: reqStr, file: str, block: json, tags: tagList, links: json, metadata: json },
  addRelationshipExtend: {
    source: reqStr,
    target: reqStr,
    matchKind: str,
    matchTitle: str,
    matchBidirectional: valueBool,
    position: json,
    file: str, block: json,
    kindForm: str,
    tags: tagList,
    links: json,
    metadata: json,
    shared: presence,
  },
  updateElementExtend: { fqn: reqStr, file: reqStr, occurrence: num, ...extendPatchFields },
  removeElementExtend: { fqn: reqStr, file: reqStr, occurrence: num },
  updateRelationshipExtend: { ...relationshipExtendFields, ...extendPatchFields },
  removeRelationshipExtend: relationshipExtendFields,
  addRelationship: { block: json,
    source: reqStr,
    target: reqStr,
    extend: json,
    label: text,
    description: text,
    technology: text,
    textPlacement: json,
    tagsPlacement: str,
    tags: tagList,
    links: json,
    metadata: json,
    style: json,
    kind: str,
    kindForm: str,
    bidirectional: presence,
    placement: str,
    file: str,
    shared: presence,
  },
  updateRelationship: {
    source: reqStr,
    target: reqStr,
    matchKind: str,
    matchTitle: str,
    matchBidirectional: valueBool,
    position: json,
    identity: json,
    navigateTo: nullStr,
    label: nullText,
    description: nullText,
    technology: nullText,
    tags: tagList,
    links: json,
    metadata: json,
    style: json,
  },
  removeRelationship: {
    source: reqStr,
    target: reqStr,
    matchKind: str,
    matchTitle: str,
    matchBidirectional: valueBool,
    position: json,
  },
  addView: {
    block: json,
    id: reqNewViewId,
    type: reqStr,
    target: str,
    title: text,
    includes: json,
    steps: json,
    autoLayout: nullStr,
    description: text,
    extends: str,
    tags: tagList,
    links: json,
    variant: str,
    file: str,
    folder: nullStr,
  },
  addDeploymentNode: { block: json,
    parent: str,
    extend: json,
    name: reqStr,
    kind: reqStr,
    declarationForm: str,
    title: text,
    summary: text,
    description: text,
    technology: text,
    tags: tagList,
    links: json,
    style: json,
    metadata: json,
    file: str,
  },
  updateDeploymentNode: {
    id: reqStr,
    kind: str,
    declarationForm: str,
    title: nullText,
    summary: nullText,
    description: nullText,
    technology: nullText,
    tags: tagList,
    links: json,
    style: json,
    metadata: json,
  },
  removeDeploymentNode: { id: reqStr, cascade: presence },
  renameDeploymentNode: { id: reqStr, newName: reqStr },
  moveDeploymentNode: { block: json, id: reqStr, parent: reqNullStr, file: str, extend: json },
  addDeploymentInstance: {
    node: reqStr,
    element: reqStr,
    extend: json,
    name: str,
    title: text,
    summary: text,
    description: text,
    technology: text,
    tags: tagList,
    links: json,
    style: json,
    metadata: json,
  },
  updateDeploymentInstance: {
    id: reqStr,
    title: nullText,
    summary: nullText,
    description: nullText,
    technology: nullText,
    tags: tagList,
    links: json,
    style: json,
    metadata: json,
  },
  removeDeploymentInstance: { id: reqStr, cascade: presence },
  renameDeploymentInstance: { id: reqStr, newName: reqStr },
  moveDeploymentInstance: { id: reqStr, parent: reqStr, extend: json },
  addDeploymentRelationship: { block: json,
    source: reqJson,
    target: reqJson,
    extend: json,
    placement: str,
    kind: str,
    kindForm: str,
    bidirectional: presence,
    title: text,
    description: text,
    technology: text,
    tags: tagList,
    links: json,
    metadata: json,
    style: json,
    file: str,
  },
  updateDeploymentRelationship: {
    source: reqJson,
    target: reqJson,
    matchKind: str,
    matchTitle: str,
    address: json,
    identity: json,
    title: nullText,
    description: nullText,
    technology: nullText,
    tags: tagList,
    links: json,
    metadata: json,
    style: json,
  },
  removeDeploymentRelationship: { source: reqJson, target: reqJson, matchKind: str, matchTitle: str, address: json },
  addDeploymentExtend: { node: reqStr, file: str, block: json, tags: tagList, links: json, metadata: json },
  updateDeploymentExtend: { node: reqStr, file: reqStr, occurrence: num, ...extendPatchFields },
  editMetadataOccurrence: { owner: reqJson, edit: reqJson },
  removeDeploymentExtend: { node: reqStr, file: reqStr, occurrence: num },
  updateView: {
    block: json,
    id: reqView,
    title: nullText,
    description: nullText,
    tags: tagList,
    links: json,
    autoLayout: nullStr,
    order: { kind: 'nullableNumber' },
    routing: nullStr,
    variant: nullStr,
    folder: nullStr,
    target: nullStr,
    extends: nullStr,
    type: str,
  },
  addViewRule: { id: reqView, rule: reqJson, before: json, into: json },
  replaceViewRule: { id: reqView, address: reqJson, rule: reqJson },
  updateViewRule: { id: reqView, address: reqJson, patch: reqJson },
  moveViewRule: { id: reqView, from: reqJson, to: reqJson },
  removeViewRule: { id: reqView, address: reqJson },
  addViewRuleItem: { id: reqView, rule: reqJson, item: reqStr, before: json },
  updateViewRuleItem: { id: reqView, address: reqJson, patch: reqJson },
  removeViewRuleItem: { id: reqView, address: reqJson },
  addViewRuleTarget: { id: reqView, rule: reqJson, target: reqStr, before: json },
  updateViewRuleTarget: { id: reqView, address: reqJson, target: reqStr },
  removeViewRuleTarget: { id: reqView, address: reqJson },
  updateViewsBlock: { block: reqJson, folder: nullStr },
  addViewsBlockStyle: { block: reqJson, rule: reqJson, before: json },
  updateViewsBlockStyle: { block: reqJson, address: reqJson, patch: reqJson },
  removeViewsBlockStyle: { block: reqJson, address: reqJson },
  addViewsBlockStyleTarget: { block: reqJson, style: reqJson, target: reqStr, before: json },
  updateViewsBlockStyleTarget: { block: reqJson, address: reqJson, target: reqStr },
  removeViewsBlockStyleTarget: { block: reqJson, address: reqJson },
  addGlobalPredicateGroup: { name: reqStr, predicates: reqJson, file: str, block: json },
  addGlobalDynamicPredicateGroup: { name: reqStr, predicates: reqJson, file: str, block: json },
  addGlobalStyle: { name: reqStr, targets: reqStr, style: json, notation: text, file: str, block: json },
  addGlobalStyleGroup: { name: reqStr, styles: reqJson, file: str, block: json },
  updateGlobalStyle: { name: reqStr, patch: reqJson },
  addGlobalRule: { type: reqStr, name: reqStr, rule: reqJson, before: json },
  updateGlobalRule: { type: reqStr, name: reqStr, address: reqJson, rule: reqJson },
  removeGlobalRule: { type: reqStr, name: reqStr, address: reqJson },
  addGlobalRuleItem: { type: reqStr, name: reqStr, rule: reqJson, item: reqStr, before: json },
  updateGlobalRuleItem: { type: reqStr, name: reqStr, address: reqJson, patch: reqJson },
  removeGlobalRuleItem: { type: reqStr, name: reqStr, address: reqJson },
  addGlobalTarget: { type: reqStr, name: reqStr, at: reqJson, target: reqStr, before: json },
  updateGlobalTarget: { type: reqStr, name: reqStr, address: reqJson, target: reqStr },
  removeGlobalTarget: { type: reqStr, name: reqStr, address: reqJson },
  renameGlobal: { type: reqStr, name: reqStr, newName: reqStr },
  removeGlobal: { type: reqStr, name: reqStr, cascade: presence },
  renameView: { id: reqStr, newId: reqStr },
  moveView: { id: reqView, file: str, block: json, folder: nullStr },
  removeView: { id: reqView, cascade: presence },
  addViewFlow: { id: reqView, path: reqJson, flow: reqJson },
  addViewFlowPart: { id: reqView, path: reqJson, part: reqJson },
  updateViewFlow: { id: reqView, address: reqJson, patch: reqJson },
  updateViewFlowPart: { id: reqView, address: reqJson, patch: reqJson },
  removeViewFlowPart: { id: reqView, address: reqJson },
  moveViewFlowPart: { id: reqView, from: reqJson, to: reqJson },
  addViewStep: { id: reqView, step: reqJson, path: json },
  addViewChain: { id: reqView, chain: reqJson, path: json },
  addViewChainSegment: { id: reqView, address: reqJson, at: { kind: 'number', required: true }, segment: reqJson },
  removeViewChainSegment: { id: reqView, address: reqJson },
  updateViewStep: { id: reqView, address: reqJson, patch: reqJson },
  moveViewStep: { id: reqView, from: reqJson, to: reqJson },
  removeViewStep: { id: reqView, address: reqJson },
  addViewParallel: { id: reqView, path: json, statements: json, steps: json },
} as const satisfies OperationFieldTable;

/** The names `apply` accepts in a mutation of `op`: `op` and the operation's fields. */
function acceptedFields(op: Mutation['op']): string[] {
  return ['op', ...Object.keys(MUTATION_FIELDS[op])];
}

const MUTATIONS_FILE_FIELDS = ['mutations'] as const satisfies ReadonlyArray<keyof MutationsFile>;

/** The kind types of the kind ops (`addKind`, `updateKind`, `renameKind`, `removeKind`). */
const KIND_TYPES: readonly KindTypeName[] = ['element', 'relationship', 'deploymentNode'];

function isKnownOp(op: unknown): op is Mutation['op'] {
  return typeof op === 'string' && Object.prototype.hasOwnProperty.call(MUTATION_FIELDS, op);
}

/** An update op must change something: at least one of `fields` is given. */
function requirePatchField(m: JsonObject, path: string, fields: ReadonlyArray<string>): void {
  if (!fields.some((key) => m[key] !== undefined)) {
    throw new MutationsFileError(path, `${String(m.op)} requires at least one of ${fields.join(', ')}`);
  }
}

/** The library selector of a deployment relationship mutation. */
export function deploymentRelationshipSelector(
  m: JsonObject | UpdateDeploymentRelationshipMutation | RemoveDeploymentRelationshipMutation,
): DeploymentRelationshipSelector {
  return {
    source: m.source as DeploymentEndpoint,
    target: m.target as DeploymentEndpoint,
    ...(m.matchKind !== undefined && { kind: m.matchKind as string }),
    ...(m.matchTitle !== undefined && { title: m.matchTitle as string }),
    ...(m.address !== undefined && { address: m.address as DeploymentRelationshipSelector['address'] }),
  };
}

/**
 * Check the view selector `id` of a mutation whose operation selects a view
 * (P6), the first check of {@link validateMutation}: a transport that
 * decodes other fields first (the operation commands) calls it before them,
 * so a malformed selector is refused before any other input (US-2).
 */
export function validateViewSelector(m: JsonObject, path: string): void {
  if (isKnownOp(m.op) && selectsView(m.op)) requireViewSelector(m, m.op, path);
}

/**
 * Validate one mutation object: its fields and their shapes, unknown fields,
 * and the value checks that need no loaded files.  A violation is a
 * {@link MutationsFileError} whose path starts with `path` (`mutations[2]` in
 * the `apply` file), e.g. `mutations[2].links[0].url`.
 */
export function validateMutation(m: JsonObject, path: string): void {
  validateViewSelector(m, path);
  if (isKnownOp(m.op)) {
    const op = m.op;
    rejectUnknownFields(m, acceptedFields(op), path, `op '${op}'`);
    const fields = MUTATION_FIELDS[op];
    if (m.block !== undefined && 'block' in fields && !('required' in fields.block)) {
      formChecks(op, path, () => blockAddressShape(m.block));
    }
  }
  switch (m.op) {
    case 'addBlock':
      formChecks(m.op, path, () => blockTypeShape(m.type));
      requireString(m, 'file', path);
      optionalString(m, 'folder', path);
      return;
    case 'removeBlock':
      formChecks(m.op, path, () => {
        blockTypeShape(m.type);
        blockAddressShape(m.block);
      });
      return;
    case 'addImport':
      if (m.into !== undefined) {
        formChecks('addImport', path, () => checkAddImportIntoShape(m));
        return;
      }
      requireString(m, 'project', path);
      requireString(m, 'name', path);
      optionalString(m, 'file', path);
      optionalEnum(m, 'form', path, ['single', 'list']);
      return;
    case 'addLibraryIcon':
      requireString(m, 'name', path);
      optionalString(m, 'file', path);
      return;
    case 'updateImport':
      formChecks('updateImport', path, () => {
        const selector: unknown = m;
        checkImportSelectorShape(selector);
        checkImportPatchShape(m.patch);
      });
      return;
    case 'removeImport':
    case 'removeLibraryIcon':
    case 'renameLibraryIcon':
      occurrenceSelector(m, path, m.op);
      if (m.op === 'renameLibraryIcon') requireString(m, 'newName', path);
      return;
    case 'addElement':
      for (const key of ['kind', 'id']) requireString(m, key, path);
      optionalEnum(m, 'declarationForm', path, DECLARATION_FORMS);
      for (const key of ['parent', 'file', 'bodyIcon']) optionalString(m, key, path);
      if (m.textPlacement !== undefined) formChecks('addElement', path, () => {
        const placements = readElementTextPlacement(m.textPlacement, false);
        checkDeclarationTextInputs(m as DeclarationPropertyPatch, placements);
        for (const key of ELEMENT_INLINE_TEXT_KEYS) {
          if (placements[key] && m[key] === undefined) {
            throw new InvalidWriteError(`textPlacement.${key}`, 'placement requires a supplied text value');
          }
        }
      });
      for (const key of ['title', 'summary', 'description', 'technology']) optionalText(m, key, path);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalStyle(m, path, 'element');
      optionalMetadata(m, path, false);
      formChecks('addElement', path, () => {
        if (m.extend !== undefined) checkLogicalExtendPlacement(m.extend, m.parent, m.file);
        checkElementName(m.id as string);
        checkBodyIcon(m.bodyIcon as string | undefined);
        checkKind(m.kind as string, 'element', undefined);
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        checkStyle(m.style as ElementStyle | undefined, 'element', undefined);
      });
      return;
    case 'updateElement':
      requireString(m, 'fqn', path);
      optionalString(m, 'kind', path);
      optionalEnum(m, 'declarationForm', path, DECLARATION_FORMS);
      if (m.textPlacement !== undefined) formChecks('updateElement', path, () => {
        checkDeclarationTextInputs(m as DeclarationPropertyPatch, readElementTextPlacement(m.textPlacement, true));
      });
      for (const key of ['title', 'summary', 'description', 'technology']) optionalText(m, key, path, true);
      optionalNullableString(m, 'bodyIcon', path);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalStyle(m, path, 'element', true);
      optionalMetadata(m, path, true);
      formChecks('updateElement', path, () => {
        if (m.kind !== undefined) checkKind(m.kind as string, 'element', undefined);
        if (m.bodyIcon !== null) checkBodyIcon(m.bodyIcon as string | undefined);
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        checkDeclarationStylePatch(m.style, 'element');
      });
      return;
    case 'removeElement':
      requireString(m, 'fqn', path);
      optionalBoolean(m, 'cascade', path);
      return;
    case 'renameElement':
      requireString(m, 'fqn', path);
      requireString(m, 'newName', path);
      formChecks('renameElement', path, () => checkElementName(m.newName as string, 'newName'));
      return;
    case 'moveElement':
      requireString(m, 'fqn', path);
      if (m.parent !== null) requireString(m, 'parent', path);
      optionalString(m, 'file', path);
      if (m.extend !== undefined) formChecks('moveElement', path, () => {
        checkReferenceForm(m.fqn as string, 'fqn');
        checkLogicalExtendPlacement(m.extend, m.parent, m.file);
      });
      return;
    case 'addKind':
    case 'updateKind':
    case 'renameKind':
    case 'removeKind': {
      if (!KIND_TYPES.includes(m.type as KindTypeName)) {
        throw new MutationsFileError(
          `${path}.type`,
          `expected one of ${KIND_TYPES.map((t) => `'${t}'`).join(', ')}, got ${typeof m.type === 'string' ? `'${m.type}'` : describeValue(m.type)}`,
        );
      }
      requireString(m, 'name', path);
      if (m.op === 'renameKind') requireString(m, 'newName', path);
      if (m.op === 'renameKind' || m.op === 'removeKind') return;
      const fields = ['title', 'summary', 'description', 'technology', 'notation'];
      const patch = m.op === 'updateKind';
      for (const key of fields) optionalText(m, key, path, patch);
      const styleTarget = m.type === 'relationship' ? 'relationship' : 'element';
      const resetStyle = patch && (m.type === 'element' || m.type === 'deploymentNode') && m.style === null;
      if (!resetStyle) optionalStyle(m, path, styleTarget, patch);
      if (!patch || m.multiple !== null) optionalBoolean(m, 'multiple', path);
      if (!patch) optionalString(m, 'file', path);
      else requirePatchField(m, path, [...fields, 'tags', 'links', 'style', 'multiple']);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      formChecks(m.op, path, () => {
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
      });
      return;
    }
    case 'addTag':
      requireString(m, 'name', path);
      optionalString(m, 'file', path);
      optionalString(m, 'color', path);
      return;
    case 'updateTag':
      requireString(m, 'name', path);
      if (m.color !== null) requireString(m, 'color', path);
      return;
    case 'addColor':
    case 'updateColor':
      requireString(m, 'name', path);
      requireString(m, 'value', path);
      if (m.op === 'addColor') optionalString(m, 'file', path);
      return;
    case 'removeColor':
      requireString(m, 'name', path);
      optionalString(m, 'replacement', path);
      optionalBoolean(m, 'cascade', path);
      return;
    case 'renameColor':
    case 'renameTag':
      requireString(m, 'name', path);
      requireString(m, 'newName', path);
      return;
    case 'removeTag':
      requireString(m, 'name', path);
      return;
    case 'addElementExtend':
    case 'addRelationshipExtend':
      if (m.op === 'addElementExtend') {
        requireString(m, 'fqn', path);
      } else {
        requireString(m, 'source', path);
        requireString(m, 'target', path);
        optionalString(m, 'matchKind', path);
        optionalString(m, 'matchTitle', path);
        optionalBoolean(m, 'matchBidirectional', path);
        optionalPosition(m, path);
        optionalBoolean(m, 'shared', path);
        optionalEnum(m, 'kindForm', path, ['bracket', 'dot']);
      }
      if (m.block === undefined) requireString(m, 'file', path);
      else optionalString(m, 'file', path);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalMetadata(m, path, false);
      formChecks(m.op, path, () => {
        if (m.op === 'addElementExtend') checkReferenceForm(m.fqn as string, 'fqn');
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
      });
      return;
    case 'addRelationship':
      requireString(m, 'source', path);
      requireString(m, 'target', path);
      for (const key of ['label', 'description', 'technology']) optionalText(m, key, path);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalStyle(m, path, 'relationship');
      optionalMetadata(m, path, false);
      optionalString(m, 'kind', path);
      optionalEnum(m, 'kindForm', path, ['bracket', 'dot']);
      optionalBoolean(m, 'bidirectional', path);
      optionalEnum(m, 'placement', path, ['top', 'nested']);
      optionalString(m, 'file', path);
      optionalBoolean(m, 'shared', path);
      formChecks('addRelationship', path, () => {
        checkRelationshipPlacements(m.label as TextInput | undefined, m as unknown as AddRelationshipMutation);
        if (m.extend !== undefined) checkRelationshipExtendPlacement(m.extend, m.source, m.target, m.placement, m.file);
        else {
          checkReferenceForm(m.source as string, 'source');
          checkReferenceForm(m.target as string, 'target');
        }
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        checkStyle(m.style as RelationshipStyle | undefined, 'relationship', undefined);
      });
      return;
    case 'updateElementExtend':
    case 'removeElementExtend':
    case 'updateRelationshipExtend':
    case 'removeRelationshipExtend': {
      const op = m.op;
      formChecks(op, path, () => {
        if (op === 'updateElementExtend' || op === 'removeElementExtend') {
          checkReferenceForm(m.fqn as string, 'fqn');
          checkExtendAddress(m, '');
        } else checkRelationshipExtendSelector(m);
        if (op === 'updateElementExtend' || op === 'updateRelationshipExtend') {
          checkExtendContributionPatch({ tags: m.tags, links: m.links, metadata: m.metadata });
        }
      });
      return;
    }
    case 'removeRelationship':
      requireString(m, 'source', path);
      requireString(m, 'target', path);
      optionalString(m, 'matchKind', path);
      optionalString(m, 'matchTitle', path);
      optionalBoolean(m, 'matchBidirectional', path);
      optionalPosition(m, path);
      return;
    case 'updateRelationship': {
      requireString(m, 'source', path);
      requireString(m, 'target', path);
      for (const key of ['matchKind', 'matchTitle']) optionalString(m, key, path);
      for (const key of ['label', 'description', 'technology']) optionalText(m, key, path, true);
      optionalBoolean(m, 'matchBidirectional', path);
      optionalPosition(m, path);
      optionalNullableString(m, 'navigateTo', path);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalStyle(m, path, 'relationship', true);
      optionalMetadata(m, path, true);
      formChecks('updateRelationship', path, () => {
        if (m.identity !== undefined) checkRelationshipIdentity(m.identity, checkLogicalRelationshipEndpoint);
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        checkDeclarationStylePatch(m.style, 'relationship');
      });
      const updateFields = [
        'label',
        'description',
        'technology',
        'tags',
        'links',
        'metadata',
        'style',
        'identity',
        'navigateTo',
      ];
      if (!updateFields.some((key) => m[key] !== undefined)) {
        throw new MutationsFileError(
          path,
          `updateRelationship requires at least one of ${updateFields.join(', ')}`,
        );
      }
      return;
    }
    case 'addView':
      // `null` asks for an unnamed element view; an omitted id is refused as
      // the library refuses it (lc4m-59 US-2).
      if (m.id === undefined) formChecks('addView', path, () => checkNewViewId(m.id, m.type));
      else if (m.id !== null) requireString(m, 'id', path);
      if (!VIEW_TYPES.includes(m.type as AddViewMutation['type'])) {
        throw new MutationsFileError(
          `${path}.type`,
          `expected one of ${VIEW_TYPES.map((t) => `'${t}'`).join(', ')}, got ${
            typeof m.type === 'string' ? `'${m.type}'` : describeValue(m.type)
          }`,
        );
      }
      optionalString(m, 'target', path);
      optionalText(m, 'title', path);
      optionalText(m, 'description', path);
      optionalStringArray(m, 'includes', path);
      optionalNullableString(m, 'autoLayout', path);
      for (const key of ['extends', 'file']) optionalString(m, key, path);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalString(m, 'variant', path);
      optionalNullableString(m, 'folder', path);
      formChecks('addView', path, () => {
        checkNewViewId(m.id, m.type);
        if (m.type === 'element' && typeof m.target === 'string' && m.target !== '') {
          checkReferenceForm(m.target, 'target');
        }
        if (typeof m.extends === 'string' && m.extends !== '') checkViewId(m.extends, 'extends');
        checkViewIncludes(m.includes as string[] | undefined, m.type as AddViewMutation['type']);
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        checkNewViewVariant(m.variant, m.type);
        checkAutoLayout(m.autoLayout as string | null | undefined);
        checkViewsFolder(m.folder);
        checkInitialViewSteps(m.steps, m.type);
      });
      return;
    case 'updateView':
      optionalText(m, 'title', path, true);
      optionalText(m, 'description', path, true);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalNullableString(m, 'autoLayout', path);
      if (m.order !== undefined && m.order !== null && typeof m.order !== 'number') {
        throw new MutationsFileError(`${path}.order`, `expected a number or null, got ${describeValue(m.order)}`);
      }
      if (m.routing !== null) optionalEnum(m, 'routing', path, ['spline', 'ortho']);
      if (m.variant !== null) optionalEnum(m, 'variant', path, ['diagram', 'sequence']);
      optionalNullableString(m, 'folder', path);
      optionalNullableString(m, 'target', path);
      optionalNullableString(m, 'extends', path);
      optionalEnum(m, 'type', path, ['element', 'dynamic', 'deployment']);
      formChecks('updateView', path, () => {
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        if (typeof m.autoLayout === 'string' && m.autoLayout !== '') checkAutoLayout(m.autoLayout);
        checkViewsFolder(m.folder);
      });
      return;
    case 'addViewRule':
      requireRule(m, 'rule', path);
      ruleAddressAt(m, 'before', path, false);
      ruleAddressAt(m, 'into', path, false);
      return;
    case 'replaceViewRule':
      ruleAddressAt(m, 'address', path, true);
      requireRule(m, 'rule', path);
      return;
    case 'updateViewRule':
      if (isObject(m.patch) && m.patch.kind === 'autoLayout') {
        // The forms of an autoLayout patch's inputs are those the SDK checks, in its order (lc4m-64 US-7).
        formChecks(m.op, path, () => {
          ruleAddressShape(m.address, 'address');
          autoLayoutPatchShape(m.patch, 'patch');
        });
        return;
      }
      ruleAddressAt(m, 'address', path, true);
      requireRulePatch(m, 'patch', path, VIEW_RULE_PATCH_FIELDS);
      return;
    case 'moveViewRule':
      ruleAddressAt(m, 'from', path, true);
      pathAt(m, 'to', path, true);
      return;
    case 'removeViewRule':
      ruleAddressAt(m, 'address', path, true);
      return;
    case 'addViewRuleItem':
      // The shape check the SDK runs (T001), not the released `ruleAddressAt`, so the field paths agree.
      formChecks(m.op, path, () => {
        ruleAddressShape(m.rule, 'rule');
        itemTextShape(m.item);
        if (m.before !== undefined) partAddressShape(m.before, 'before');
      });
      return;
    case 'updateViewRuleItem':
      formChecks(m.op, path, () => {
        compositeAddressShape(m.address, 'address', 'viewRule', 'item');
        itemPatchShape(m.patch);
      });
      return;
    case 'removeViewRuleItem':
      formChecks(m.op, path, () => compositeAddressShape(m.address, 'address', 'viewRule', 'item'));
      return;
    // The target writes: the input shapes the SDK checks first (T001), so the three transports report one field.
    case 'addViewRuleTarget':
      formChecks(m.op, path, () => {
        ruleAddressShape(m.rule, 'rule');
        targetTextShape(m.target);
        if (m.before !== undefined) partAddressShape(m.before, 'before');
      });
      return;
    case 'updateViewRuleTarget':
      formChecks(m.op, path, () => {
        compositeAddressShape(m.address, 'address', 'viewRule', 'target');
        targetTextShape(m.target);
      });
      return;
    case 'removeViewRuleTarget':
      formChecks(m.op, path, () => compositeAddressShape(m.address, 'address', 'viewRule', 'target'));
      return;
    case 'addViewsBlockStyleTarget':
      formChecks(m.op, path, () => {
        viewsBlockAddressShape(m.block);
        partAddressShape(m.style, 'style');
        targetTextShape(m.target);
        if (m.before !== undefined) partAddressShape(m.before, 'before');
      });
      return;
    case 'updateViewsBlockStyleTarget':
      formChecks(m.op, path, () => {
        viewsBlockAddressShape(m.block);
        compositeAddressShape(m.address, 'address', 'indexed', 'target');
        targetTextShape(m.target);
      });
      return;
    case 'removeViewsBlockStyleTarget':
      formChecks(m.op, path, () => {
        viewsBlockAddressShape(m.block);
        compositeAddressShape(m.address, 'address', 'indexed', 'target');
      });
      return;
    case 'addGlobalTarget':
      formChecks(m.op, path, () => {
        globalTypeShape(m.type, 'target');
        globalNameShape(m.name);
        globalTargetListShape(m.type, m.at, 'at');
        targetTextShape(m.target);
        if (m.before !== undefined) partAddressShape(m.before, 'before');
      });
      return;
    case 'updateGlobalTarget':
      formChecks(m.op, path, () => {
        globalTypeShape(m.type, 'target');
        globalNameShape(m.name);
        compositeAddressShape(m.address, 'address', m.type, 'target');
        targetTextShape(m.target);
      });
      return;
    case 'removeGlobalTarget':
      formChecks(m.op, path, () => {
        globalTypeShape(m.type, 'target');
        globalNameShape(m.name);
        compositeAddressShape(m.address, 'address', m.type, 'target');
      });
      return;
    case 'updateViewsBlock':
      requireBlockAddress(m, 'block', path);
      optionalNullableString(m, 'folder', path);
      formChecks('updateViewsBlock', path, () => checkViewsFolder(m.folder));
      return;
    case 'addViewsBlockStyle':
      requireBlockAddress(m, 'block', path);
      requireRule(m, 'rule', path);
      blockStyleAddressAt(m, 'before', path, false);
      return;
    case 'updateViewsBlockStyle':
      requireBlockAddress(m, 'block', path);
      blockStyleAddressAt(m, 'address', path, true);
      requireRulePatch(m, 'patch', path);
      return;
    case 'removeViewsBlockStyle':
      requireBlockAddress(m, 'block', path);
      blockStyleAddressAt(m, 'address', path, true);
      return;
    case 'addGlobalPredicateGroup':
    case 'addGlobalDynamicPredicateGroup':
    case 'addGlobalStyleGroup': {
      requireString(m, 'name', path);
      const key = m.op === 'addGlobalStyleGroup' ? 'styles' : 'predicates';
      requireRuleList(m, key, path);
      optionalString(m, 'file', path);
      return;
    }
    case 'updateGlobalStyle': {
      requireString(m, 'name', path);
      const patch = objectAt(m, 'patch', path, 'a global style patch { targets?, style?, notation? }', true)!;
      rejectUnknownFields(patch, GLOBAL_STYLE_PATCH_FIELDS, `${path}.patch`, 'a global style patch');
      // The fields of a global style patch are those of a `style` rule patch.
      requireRulePatch({ patch: { kind: 'style', ...patch } }, 'patch', path);
      return;
    }
    case 'addGlobalRule':
      requireString(m, 'type', path);
      optionalEnum(m, 'type', path, GLOBAL_TYPES);
      requireString(m, 'name', path);
      requireRule(m, 'rule', path);
      blockStyleAddressAt(m, 'before', path, false, 'a rule address');
      return;
    case 'updateGlobalRule':
      requireString(m, 'type', path);
      optionalEnum(m, 'type', path, GLOBAL_TYPES);
      requireString(m, 'name', path);
      blockStyleAddressAt(m, 'address', path, true, 'a rule address');
      if (isObject(m.rule) && m.rule.kind === 'style') requireRulePatch(m, 'rule', path);
      else requireRule(m, 'rule', path);
      return;
    case 'removeGlobal':
      requireString(m, 'type', path);
      optionalEnum(m, 'type', path, GLOBAL_TYPES);
      requireString(m, 'name', path);
      optionalBoolean(m, 'cascade', path);
      return;
    case 'renameGlobal':
      requireString(m, 'type', path);
      optionalEnum(m, 'type', path, GLOBAL_TYPES);
      requireString(m, 'name', path);
      requireString(m, 'newName', path);
      return;
    case 'removeGlobalRule':
      requireString(m, 'type', path);
      optionalEnum(m, 'type', path, GLOBAL_TYPES);
      requireString(m, 'name', path);
      blockStyleAddressAt(m, 'address', path, true, 'a rule address');
      return;
    case 'addGlobalRuleItem':
      formChecks(m.op, path, () => {
        globalTypeShape(m.type, 'item');
        globalNameShape(m.name);
        partAddressShape(m.rule, 'rule');
        itemTextShape(m.item);
        if (m.before !== undefined) partAddressShape(m.before, 'before');
      });
      return;
    case 'updateGlobalRuleItem':
      formChecks(m.op, path, () => {
        globalTypeShape(m.type, 'item');
        globalNameShape(m.name);
        compositeAddressShape(m.address, 'address', 'indexed', 'item');
        itemPatchShape(m.patch);
      });
      return;
    case 'removeGlobalRuleItem':
      formChecks(m.op, path, () => {
        globalTypeShape(m.type, 'item');
        globalNameShape(m.name);
        compositeAddressShape(m.address, 'address', 'indexed', 'item');
      });
      return;
    case 'addGlobalStyle':
      requireString(m, 'name', path);
      requireString(m, 'targets', path);
      optionalStyle(m, path, 'element');
      optionalText(m, 'notation', path);
      optionalString(m, 'file', path);
      formChecks('addGlobalStyle', path, () => checkStyle(m.style as ElementStyle | undefined, 'element', undefined));
      return;
    case 'renameView':
      // A named view only: `id` is a view id, not an address (lc4m-59 US-1).
      requireString(m, 'id', path);
      requireString(m, 'newId', path);
      formChecks('renameView', path, () => checkViewId(m.newId as string, 'newId'));
      return;
    case 'moveView':
      if (m.block === undefined) requireString(m, 'file', path);
      else optionalString(m, 'file', path);
      optionalNullableString(m, 'folder', path);
      formChecks('moveView', path, () => checkViewsFolder(m.folder));
      return;
    case 'removeView':
      optionalBoolean(m, 'cascade', path);
      return;
    case 'addViewFlow':
    case 'addViewFlowPart':
      formChecks(m.op, path, () => {
        checkFlowPath(m.path, 'path');
        if (m.op === 'addViewFlow') checkViewFlowSpec(m.flow);
        else checkViewFlowPartSpec(m.part);
      });
      return;
    case 'updateViewFlow':
    case 'updateViewFlowPart':
      formChecks(m.op, path, () => {
        checkFlowAddress(m.address);
        checkFlowTitlePatch(m.patch);
      });
      return;
    case 'removeViewFlowPart':
      formChecks(m.op, path, () => checkFlowAddress(m.address));
      return;
    case 'moveViewFlowPart':
      formChecks(m.op, path, () => checkFlowAddress(m.from, 'from'));
      pathAt(m, 'to', path, true);
      return;
    case 'addViewStep':
      formChecks(m.op, path, () => checkStructuredStep(m.step, 'step'));
      pathAt(m, 'path', path, false);
      return;
    case 'addViewChain':
      formChecks(m.op, path, () => checkViewChainSpec(m.chain, 'chain'));
      pathAt(m, 'path', path, false);
      return;
    case 'addViewChainSegment':
      requireChainAddress(m, path);
      if (!isIndex(m.at)) throw new MutationsFileError(`${path}.at`, 'expected a non-negative integer');
      formChecks(m.op, path, () => checkChainSegmentInput(m.segment, 'segment', m.at === 0));
      return;
    case 'removeViewChainSegment':
      requireStepAddress(m, 'address', path, true);
      return;
    case 'updateViewStep':
      requireStepAddress(m, 'address', path);
      formChecks(m.op, path, () => checkStructuredStep(m.patch, 'patch', true));
      return;
    case 'moveViewStep':
      requireStepAddress(m, 'from', path);
      pathAt(m, 'to', path, true);
      return;
    case 'removeViewStep':
      requireStepAddress(m, 'address', path);
      return;
    case 'addViewParallel':
      pathAt(m, 'path', path, false);
      optionalStatements(m, path);
      optionalSteps(m, path);
      if (m.statements === undefined && m.steps === undefined) {
        throw new MutationsFileError(`${path}.statements`, 'addViewParallel requires statements, steps or both');
      }
      return;
    case 'addDeploymentNode':
      optionalString(m, 'parent', path);
      requireString(m, 'name', path);
      requireString(m, 'kind', path);
      optionalEnum(m, 'declarationForm', path, DECLARATION_FORMS);
      optionalString(m, 'file', path);
      for (const key of ['title', 'summary', 'description', 'technology']) optionalText(m, key, path);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalStyle(m, path, 'element');
      optionalMetadata(m, path, false);
      formChecks('addDeploymentNode', path, () => {
        if (m.extend !== undefined) checkDeploymentExtendPlacement(m.extend, m.parent, m.file, 'parent');
        checkElementName(m.name as string);
        checkKind(m.kind as string, 'deploymentNode', undefined);
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        checkStyle(m.style as ElementStyle | undefined, 'element', undefined);
      });
      return;
    case 'updateDeploymentNode':
    case 'updateDeploymentInstance':
      requireString(m, 'id', path);
      if (m.op === 'updateDeploymentNode') {
        optionalString(m, 'kind', path);
        optionalEnum(m, 'declarationForm', path, DECLARATION_FORMS);
      }
      for (const key of ['title', 'summary', 'description', 'technology']) optionalText(m, key, path, true);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalStyle(m, path, 'element', true);
      optionalMetadata(m, path, true);
      formChecks(m.op, path, () => {
        if (m.op === 'updateDeploymentNode' && m.kind !== undefined) checkKind(m.kind as string, 'deploymentNode', undefined);
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        checkDeclarationStylePatch(m.style, 'element');
      });
      requirePatchField(m, path, [
        'title', 'summary', 'description', 'technology', 'tags', 'links', 'style', 'metadata',
        ...(m.op === 'updateDeploymentNode' ? ['declarationForm', 'kind'] : []),
      ]);
      return;
    case 'removeDeploymentNode':
    case 'removeDeploymentInstance':
      requireString(m, 'id', path);
      optionalBoolean(m, 'cascade', path);
      return;
    case 'renameDeploymentNode':
    case 'renameDeploymentInstance':
      requireString(m, 'id', path);
      requireString(m, 'newName', path);
      formChecks(m.op, path, () => {
        checkReferenceForm(m.id as string, 'id');
        checkElementName(m.newName as string, 'newName');
      });
      return;
    case 'moveDeploymentNode':
    case 'moveDeploymentInstance':
      requireString(m, 'id', path);
      formChecks(m.op, path, () => {
        checkDeploymentMoveTarget(m as unknown as MoveDeploymentNodeTarget, m.op === 'moveDeploymentNode');
        checkReferenceForm(m.id as string, 'id');
      });
      if (m.op === 'moveDeploymentNode') optionalString(m, 'file', path);
      return;
    case 'addDeploymentInstance':
      requireString(m, 'node', path);
      requireString(m, 'element', path);
      optionalString(m, 'name', path);
      for (const key of ['title', 'summary', 'description', 'technology']) optionalText(m, key, path);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalStyle(m, path, 'element');
      optionalMetadata(m, path, false);
      formChecks('addDeploymentInstance', path, () => {
        if (m.name !== undefined) checkElementName(m.name as string);
        if (m.extend !== undefined) {
          checkDeploymentExtendPlacement(m.extend, m.node, m.file, 'node');
          checkReferenceInput(m.element as string, 'element');
        } else checkReferenceForm(m.element as string, 'element');
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        checkStyle(m.style as ElementStyle | undefined, 'element', undefined);
      });
      return;
    case 'addDeploymentRelationship':
      requireEndpoint(m, 'source', path);
      requireEndpoint(m, 'target', path);
      for (const key of ['kind', 'file']) optionalString(m, key, path);
      for (const key of ['title', 'description', 'technology']) optionalText(m, key, path);
      optionalBoolean(m, 'bidirectional', path);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalStyle(m, path, 'relationship');
      optionalMetadata(m, path, false);
      formChecks('addDeploymentRelationship', path, () => {
        checkDeploymentRelationshipPlacement(m);
        checkEndpointForm(m.source as DeploymentEndpoint, 'source');
        checkEndpointForm(m.target as DeploymentEndpoint, 'target');
        if (m.kind !== undefined) checkKind(m.kind as string, 'relationship', undefined);
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        checkStyle(m.style as RelationshipStyle | undefined, 'relationship', undefined);
      });
      return;
    case 'updateDeploymentRelationship':
      requireEndpoint(m, 'source', path);
      requireEndpoint(m, 'target', path);
      for (const key of ['matchKind', 'matchTitle']) optionalString(m, key, path);
      for (const key of ['title', 'description', 'technology']) optionalText(m, key, path, true);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalStyle(m, path, 'relationship', true);
      optionalMetadata(m, path, true);
      formChecks('updateDeploymentRelationship', path, () => {
        checkSelectorForm(deploymentRelationshipSelector(m));
        if (m.identity !== undefined) checkDeploymentRelationshipIdentity(m.identity);
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
        checkDeclarationStylePatch(m.style, 'relationship');
      });
      requirePatchField(m, path, ['identity', 'title', 'description', 'technology', 'tags', 'links', 'metadata', 'style']);
      return;
    case 'removeDeploymentRelationship':
      requireEndpoint(m, 'source', path);
      requireEndpoint(m, 'target', path);
      optionalString(m, 'matchKind', path);
      optionalString(m, 'matchTitle', path);
      formChecks('removeDeploymentRelationship', path, () => {
        checkSelectorForm(deploymentRelationshipSelector(m));
      });
      return;
    case 'addDeploymentExtend': {
      requireString(m, 'node', path);
      if (m.block === undefined) requireString(m, 'file', path);
      else optionalString(m, 'file', path);
      optionalStringArray(m, 'tags', path);
      optionalLinks(m, path);
      optionalMetadata(m, path, false);
      formChecks('addDeploymentExtend', path, () => {
        checkReferenceForm(m.node as string, 'node');
        checkTags(m.tags as string[] | undefined, undefined);
        checkLinks(m.links as LinkSpec[] | undefined);
      });
      const contributes =
        (m.tags as string[] | undefined)?.length ||
        (m.links as LinkSpec[] | undefined)?.length ||
        Object.keys((m.metadata as JsonObject | undefined) ?? {}).length;
      if (!contributes) {
        throw new MutationsFileError(path, 'addDeploymentExtend requires at least one tag, link or metadata key');
      }
      return;
    }
    case 'removeDeploymentExtend':
      requireString(m, 'node', path);
      requireString(m, 'file', path);
      optionalPositiveInteger(m, 'occurrence', path);
      formChecks('removeDeploymentExtend', path, () => checkReferenceForm(m.node as string, 'node'));
      return;
    case 'updateDeploymentExtend':
      formChecks('updateDeploymentExtend', path, () => {
        checkReferenceForm(m.node as string, 'node');
        checkExtendAddress(m, '');
        checkExtendContributionPatch({ tags: m.tags, links: m.links, metadata: m.metadata });
      });
      return;
    case 'editMetadataOccurrence':
      // The SDK's steps 1 and 2, in its order, so a refusal names the same field (ИНВ-8).
      formChecks(m.op, path, () => {
        checkMetadataOwnerShape(m.owner);
        checkOccurrenceEdit(m.edit);
        checkOccurrenceValue(m.edit as MetadataOccurrenceEdit);
      });
      return;
    default:
      throw new MutationsFileError(
        `${path}.op`,
        typeof m.op === 'string'
          ? `unknown mutation op '${m.op}'`
          : `expected a string, got ${describeValue(m.op)}`,
      );
  }
}

/**
 * Validate parsed JSON against the `apply` mutations file format.
 *
 * @param data - Result of `JSON.parse` on the mutations file
 * @returns The same value, typed as {@link MutationsFile}
 * @throws {MutationsFileError} on the first value of the wrong shape or type
 */
export function parseMutationsFile(data: unknown): MutationsFile {
  if (!isObject(data)) {
    throw new MutationsFileError(
      '(root)',
      `expected an object with a "mutations" array, got ${describeValue(data)}`,
    );
  }
  rejectUnknownFields(data, MUTATIONS_FILE_FIELDS, '', 'the mutations file');
  if (!Array.isArray(data.mutations)) {
    throw new MutationsFileError(
      'mutations',
      `expected an array, got ${describeValue(data.mutations)}`,
    );
  }
  data.mutations.forEach((mutation: unknown, i: number) => {
    const path = `mutations[${i}]`;
    if (!isObject(mutation)) {
      throw new MutationsFileError(
        path,
        `expected a mutation object, got ${describeValue(mutation)}`,
      );
    }
    validateMutation(mutation, path);
  });
  return data as unknown as MutationsFile;
}
