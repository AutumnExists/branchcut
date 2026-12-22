import { z } from "zod";

export const SCHEMA_VERSION = "0.2.0" as const;

export const PositionSchema = z.object({
  x: z.number(),
  y: z.number()
});
export type Position = z.infer<typeof PositionSchema>;

export const ImageAssetObjectSchema = z.object({
  path: z.string().min(1),
  label: z.string().optional(),
  description: z.string().optional(),
  tags: z.array(z.string()).optional()
});
export type ImageAssetObject = z.infer<typeof ImageAssetObjectSchema>;

export const ImageAssetEntrySchema = z.union([
  z.string().min(1),
  ImageAssetObjectSchema
]);
export type ImageAssetEntry = z.infer<typeof ImageAssetEntrySchema>;

export const AudioKindSchema = z.enum(["bgm", "sfx"]);
export type AudioKind = z.infer<typeof AudioKindSchema>;

export const AudioAssetObjectSchema = z.object({
  src: z.array(z.string().min(1)).min(1),
  label: z.string().optional(),
  description: z.string().optional(),
  kind: AudioKindSchema.optional()
});
export type AudioAssetObject = z.infer<typeof AudioAssetObjectSchema>;

export const AudioAssetEntrySchema = z.union([
  z.string().min(1),
  AudioAssetObjectSchema
]);
export type AudioAssetEntry = z.infer<typeof AudioAssetEntrySchema>;

// The stage is always 16:9. Characters render as a bust shot by default; "full" shows the whole
// sprite (small units). scale/offsetY fine-tune on top of the preset; offsetY is in px of a
// 720px-tall stage and scales with the real stage height. Runtimes (web, Godot) apply these presets.
export const CharacterFramingSchema = z.enum(["bust", "full"]);
export type CharacterFraming = z.infer<typeof CharacterFramingSchema>;
export const CHARACTER_FRAMING_PRESETS: Record<CharacterFraming, { scale: number; offsetY: number }> = {
  bust: { scale: 1.9, offsetY: 400 },
  full: { scale: 1, offsetY: 0 }
};

// Up to 3 characters may share one slot. In a slot, later entries stand closer to the camera
// (drawn on top, toward the stage center); each layer behind steps outward by stepX (% of stage
// width) and shrinks by depthScale. While someone speaks, the speaker is lit and pulled to the
// front and everyone else dims to inactiveBrightness. Runtimes apply this via layoutStageCharacters.
export const MAX_CHARACTERS_PER_SLOT = 3;
export const CHARACTER_GROUP_LAYOUT = { stepX: 9, depthScale: 0.94, inactiveBrightness: 0.5 };

export const CharacterAssetSchema = z.object({
  name: z.string().min(1),
  role: z.string().optional(),
  description: z.string().optional(),
  themeColor: z.string().optional(),
  framing: CharacterFramingSchema.optional(),
  scale: z.number().positive().optional(),
  offsetY: z.number().optional(),
  defaultExpression: z.string().min(1).optional(),
  expressions: z.record(z.string(), ImageAssetEntrySchema)
});
export type CharacterAsset = z.infer<typeof CharacterAssetSchema>;

export const ProjectAssetsSchema = z.object({
  backgrounds: z.record(z.string(), ImageAssetEntrySchema).default({}),
  characters: z.record(z.string(), CharacterAssetSchema).default({}),
  cutscenes: z.record(z.string(), ImageAssetEntrySchema).default({}),
  audio: z.record(z.string(), AudioAssetEntrySchema).default({})
});
export type ProjectAssets = z.infer<typeof ProjectAssetsSchema>;

// ---------- v0.2 Integer Hidden Parameters ----------

export const VariableDefinitionSchema = z.object({
  label: z.string().min(1),
  type: z.literal("int").default("int"),
  defaultValue: z.number().int().default(0),
  min: z.number().int().optional(),
  max: z.number().int().optional(),
  scope: z.literal("run").default("run"),
  description: z.string().optional()
});
export type VariableDefinition = z.infer<typeof VariableDefinitionSchema>;

export const ParameterOpSchema = z.enum(["add", "sub", "mul", "set"]);
export type ParameterOp = z.infer<typeof ParameterOpSchema>;

export const EffectApplyPolicySchema = z.enum(["always", "once_per_run"]);
export type EffectApplyPolicy = z.infer<typeof EffectApplyPolicySchema>;

export const ParameterEffectSchema = z.object({
  variableId: z.string().min(1),
  op: ParameterOpSchema,
  /** Integer for add/sub/set; real multiplier allowed for mul (result always truncated with Math.trunc). */
  value: z.number(),
  applyPolicy: EffectApplyPolicySchema.default("always")
});
export type ParameterEffect = z.infer<typeof ParameterEffectSchema>;

export const CompareOpSchema = z.enum([">=", ">", "<=", "<", "==", "!="]);
export type CompareOp = z.infer<typeof CompareOpSchema>;

export const ParameterConditionSchema = z.object({
  variableId: z.string().min(1),
  op: CompareOpSchema,
  value: z.number().int()
});
export type ParameterCondition = z.infer<typeof ParameterConditionSchema>;

export const ChoiceLockedModeSchema = z.enum(["hide", "show_locked"]);
export type ChoiceLockedMode = z.infer<typeof ChoiceLockedModeSchema>;

export const RetryPlayModeSchema = z.enum(["once", "always"]);
export type RetryPlayMode = z.infer<typeof RetryPlayModeSchema>;

export const RetryCutsceneSchema = z.object({
  sceneRef: z.string().min(1),
  playMode: RetryPlayModeSchema.default("once")
});
export type RetryCutscene = z.infer<typeof RetryCutsceneSchema>;

export const ProjectConfigSchema = z.object({
  schemaVersion: z.string().min(1),
  id: z.string().min(1),
  title: z.string().min(1),
  locale: z.string().default("ko-KR"),
  defaultLocale: z.string().min(1).optional(),
  rewind: z.object({
    allowGameOverRetry: z.boolean().default(true),
    unlockFlowchartOnFirstEnding: z.boolean().default(true)
  }).default({
    allowGameOverRetry: true,
    unlockFlowchartOnFirstEnding: true
  }),
  assets: ProjectAssetsSchema.default({
    backgrounds: {},
    characters: {},
    cutscenes: {},
    audio: {}
  }),
  variables: z.record(z.string(), VariableDefinitionSchema).default({}),
  /** Title screen. `image` is a cutscene (CG) asset id drawn full-stage behind the menu. */
  titleScreen: z.object({
    image: z.string().min(1).optional(),
    showExtra: z.boolean().optional(),
    showSettings: z.boolean().optional()
  }).optional()
});
export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;

export const CharacterSlotSchema = z.enum(["left", "center", "right"]);
export type CharacterSlot = z.infer<typeof CharacterSlotSchema>;

export const CharacterPlacementSchema = z.object({
  id: z.string().min(1),
  expression: z.string().min(1),
  slot: CharacterSlotSchema.default("center"),
  /** Mirror the sprite horizontally (e.g. to face right from the left slot). */
  flip: z.boolean().optional()
});
export type CharacterPlacement = z.infer<typeof CharacterPlacementSchema>;

export const StageSnapshotSchema = z.object({
  bg: z.string().min(1).nullable().optional(),
  bgm: z.string().min(1).nullable().optional(),
  characters: z.array(CharacterPlacementSchema).optional()
});
export type StageSnapshot = z.infer<typeof StageSnapshotSchema>;

export const BranchChoiceSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  targetNodeId: z.string().min(1),
  conditions: z.array(ParameterConditionSchema).optional(),
  whenLocked: ChoiceLockedModeSchema.optional(),
  lockedHint: z.string().optional()
});
export type BranchChoice = z.infer<typeof BranchChoiceSchema>;

export const SceneNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal("scene"),
  title: z.string().min(1),
  chapter: z.string().optional(),
  chapterId: z.string().optional(),
  sceneRef: z.string().min(1),
  nextNodeId: z.string().min(1),
  effects: z.array(ParameterEffectSchema).optional(),
  position: PositionSchema.optional()
});
export type SceneNode = z.infer<typeof SceneNodeSchema>;

export const BranchNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal("branch"),
  title: z.string().min(1),
  chapter: z.string().optional(),
  chapterId: z.string().optional(),
  prompt: z.string().min(1),
  stageSnapshot: StageSnapshotSchema.optional(),
  onRetryFromGameOver: RetryCutsceneSchema.optional(),
  effects: z.array(ParameterEffectSchema).optional(),
  choices: z.array(BranchChoiceSchema),
  position: PositionSchema.optional()
});
export type BranchNode = z.infer<typeof BranchNodeSchema>;

export const ConditionRuleSchema = z.object({
  id: z.string().min(1),
  label: z.string().optional(),
  conditions: z.array(ParameterConditionSchema),
  targetNodeId: z.string().min(1)
});
export type ConditionRule = z.infer<typeof ConditionRuleSchema>;

export const ConditionNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal("condition"),
  title: z.string().min(1),
  chapter: z.string().optional(),
  chapterId: z.string().optional(),
  effects: z.array(ParameterEffectSchema).optional(),
  rules: z.array(ConditionRuleSchema),
  defaultTargetNodeId: z.string().min(1),
  position: PositionSchema.optional()
});
export type ConditionNode = z.infer<typeof ConditionNodeSchema>;

export const EndingTypeSchema = z.enum(["game_over", "ending"]);
export type EndingType = z.infer<typeof EndingTypeSchema>;

export const EndingNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal("ending"),
  title: z.string().min(1),
  chapter: z.string().optional(),
  chapterId: z.string().optional(),
  endingType: EndingTypeSchema,
  endingCode: z.string().min(1),
  sceneRef: z.string().min(1),
  onRetryFromGameOver: RetryCutsceneSchema.optional(),
  effects: z.array(ParameterEffectSchema).optional(),
  position: PositionSchema.optional()
});
export type EndingNode = z.infer<typeof EndingNodeSchema>;

export const GraphNodeSchema = z.discriminatedUnion("type", [
  SceneNodeSchema,
  BranchNodeSchema,
  ConditionNodeSchema,
  EndingNodeSchema
]);
export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const ChapterSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().optional(),
  color: z.string().optional(),
  position: PositionSchema
});
export type Chapter = z.infer<typeof ChapterSchema>;

export const ChapterManualEdgeSchema = z.object({
  id: z.string().min(1),
  sourceChapterId: z.string().min(1),
  targetChapterId: z.string().min(1),
  label: z.string().optional()
});
export type ChapterManualEdge = z.infer<typeof ChapterManualEdgeSchema>;

export const StoryGraphSchema = z.object({
  schemaVersion: z.string().min(1),
  startNodeId: z.string().min(1),
  chapters: z.array(ChapterSchema).optional(),
  chapterEdges: z.array(ChapterManualEdgeSchema).optional(),
  nodes: z.array(GraphNodeSchema)
});
export type StoryGraph = z.infer<typeof StoryGraphSchema>;

export const TransitionTypeSchema = z.enum(["none", "fade", "flash", "shake", "wipe_left"]);
export type TransitionType = z.infer<typeof TransitionTypeSchema>;

export const PanelLayoutSchema = z.enum(["top", "bottom", "left", "right", "center", "full"]);
export type PanelLayout = z.infer<typeof PanelLayoutSchema>;

export const PanelItemSchema = z.object({
  image: z.string().min(1),
  layout: PanelLayoutSchema.default("full"),
  caption: z.string().optional()
});
export type PanelItem = z.infer<typeof PanelItemSchema>;

export const VnBeatSchema = z.object({
  id: z.string().min(1).optional(),
  type: z.literal("vn"),
  bg: z.string().min(1).nullable().optional(),
  bgm: z.string().min(1).nullable().optional(),
  speaker: z.string().nullable().optional(),
  speakerCharacterId: z.string().min(1).nullable().optional(),
  characters: z.array(CharacterPlacementSchema).optional(),
  clearCharacters: z.boolean().optional(),
  text: z.string(),
  sfx: z.string().min(1).optional(),
  transition: TransitionTypeSchema.optional()
});
export type VnBeat = z.infer<typeof VnBeatSchema>;

export const CutsceneFullscreenBeatSchema = z.object({
  id: z.string().min(1).optional(),
  type: z.literal("cutscene"),
  mode: z.literal("fullscreen_cg"),
  image: z.string().min(1),
  transition: TransitionTypeSchema.default("fade"),
  caption: z.string().optional(),
  sfx: z.string().min(1).optional()
});
export type CutsceneFullscreenBeat = z.infer<typeof CutsceneFullscreenBeatSchema>;

export const CutscenePanelSequenceBeatSchema = z.object({
  id: z.string().min(1).optional(),
  type: z.literal("cutscene"),
  mode: z.literal("panel_sequence"),
  transition: TransitionTypeSchema.default("fade"),
  panels: z.array(PanelItemSchema),
  sfx: z.string().min(1).optional()
});
export type CutscenePanelSequenceBeat = z.infer<typeof CutscenePanelSequenceBeatSchema>;

export const AudioBeatSchema = z.object({
  id: z.string().min(1).optional(),
  type: z.literal("audio"),
  bgm: z.string().min(1).nullable().optional(),
  sfx: z.string().min(1).optional(),
  fadeMs: z.number().nonnegative().optional()
});
export type AudioBeat = z.infer<typeof AudioBeatSchema>;

export const WaitBeatSchema = z.object({
  id: z.string().min(1).optional(),
  type: z.literal("wait"),
  durationMs: z.number().nonnegative()
});
export type WaitBeat = z.infer<typeof WaitBeatSchema>;

export const BeatSchema = z.union([
  VnBeatSchema,
  CutsceneFullscreenBeatSchema,
  CutscenePanelSequenceBeatSchema,
  AudioBeatSchema,
  WaitBeatSchema
]);
export type Beat = z.infer<typeof BeatSchema>;

export const SceneFileSchema = z.object({
  schemaVersion: z.string().min(1).optional(),
  id: z.string().min(1),
  beats: z.array(BeatSchema)
});
export type SceneFile = z.infer<typeof SceneFileSchema>;

export const LocaleTableSchema = z.record(z.string(), z.string());
export type LocaleTable = z.infer<typeof LocaleTableSchema>;

export const LocaleTablesSchema = z.record(z.string(), LocaleTableSchema);
export type LocaleTables = z.infer<typeof LocaleTablesSchema>;

export const StoryBundleSchema = z.object({
  project: ProjectConfigSchema,
  graph: StoryGraphSchema,
  scenes: z.record(z.string(), SceneFileSchema),
  locales: LocaleTablesSchema.optional()
});
export type StoryBundle = z.infer<typeof StoryBundleSchema>;

// ---------- Runtime State Types ----------

export interface StageState {
  bg: string | null;
  bgm: string | null;
  characters: CharacterPlacement[];
}

export interface BranchVariableSnapshot {
  variables: Record<string, number>;
  appliedOnceEffectKeys: string[];
}

export interface BranchStackFrame {
  branchNodeId: string;
  chosenChoiceId: string;
  stageSnapshot: StageState;
  variablesSnapshot: Record<string, number>;
  appliedOnceEffectKeysSnapshot: string[];
}

export type RuntimePhase =
  | "idle"
  | "playing_scene"
  | "branch_choice"
  | "game_over"
  | "story_ending";

export interface RunSession {
  phase: RuntimePhase;
  currentNodeId: string;
  currentBeatIndex: number;
  currentSubStepIndex: number;
  stage: StageState;
  branchStack: BranchStackFrame[];
  variables: Record<string, number>;
  lastVariableDeltas: Record<string, number>;
  appliedOnceEffectKeys: string[];
  activeSceneRefOverride: string | null;
  pendingRetryBranchId: string | null;
  activeEndingNodeId: string | null;
  activeEndingCode: string | null;
}

export interface MetaSave {
  schemaVersion: string;
  projectId: string;
  unlockedFlowchart: boolean;
  visitedNodeIds: string[];
  selectedChoiceIds: string[];
  unlockedEndings: string[];
  gameOverCount: number;
  playedRetryCutsceneBranchIds: string[];
  playedRetryCutsceneGameOverIds: string[];
  branchSnapshots: Record<string, BranchVariableSnapshot>;
}

export interface EngineState {
  run: RunSession;
  meta: MetaSave;
}

export type EngineCommand =
  | { type: "START" }
  | { type: "ADVANCE" }
  | { type: "CHOOSE"; choiceId: string }
  | { type: "RETRY_LAST_BRANCH" }
  | { type: "JUMP_TO_NODE"; nodeId: string; ignoreUnlockGate?: boolean }
  | { type: "RESET_RUN" }
  | { type: "SET_VARIABLE_DEBUG"; variableId: string; value: number };

export type RuntimeEvent =
  | { type: "NODE_ENTERED"; nodeId: string; nodeType: GraphNode["type"] }
  | {
      type: "BEAT_ENTERED";
      nodeId: string;
      beatIndex: number;
      subStepIndex: number;
      beat: Beat;
    }
  | { type: "STAGE_CHANGED"; stage: StageState }
  | {
      type: "VARIABLES_CHANGED";
      variables: Record<string, number>;
      deltas: Record<string, number>;
    }
  | {
      type: "CONDITION_EVALUATED";
      nodeId: string;
      matchedRuleId: string | null;
      targetNodeId: string;
    }
  | {
      type: "RETRY_CUTSCENE_STARTED";
      branchNodeId: string;
      sceneRef: string;
    }
  | { type: "AUDIO_BGM_PLAY"; assetId: string; fadeMs?: number }
  | { type: "AUDIO_BGM_STOP"; fadeMs?: number }
  | { type: "AUDIO_SFX_PLAY"; assetId: string }
  | { type: "TRANSITION_TRIGGERED"; transition: TransitionType }
  | { type: "WAIT_REQUESTED"; durationMs: number }
  | { type: "BRANCH_ENTERED"; nodeId: string }
  | {
      type: "GAME_OVER_REACHED";
      nodeId: string;
      endingCode: string;
      canRetryLastBranch: boolean;
    }
  | {
      type: "ENDING_UNLOCKED";
      nodeId: string;
      endingCode: string;
      newlyUnlocked: boolean;
      flowchartUnlockedNow: boolean;
    }
  | { type: "META_SAVE_REQUIRED"; meta: MetaSave }
  | { type: "ERROR"; code: string; message: string };

export interface StepResult {
  state: EngineState;
  events: RuntimeEvent[];
}
