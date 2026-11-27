import { z } from "zod";

export const SCHEMA_VERSION = "0.1.0" as const;

export const PositionSchema = z.object({
  x: z.number(),
  y: z.number()
});
export type Position = z.infer<typeof PositionSchema>;

export const ImageAssetObjectSchema = z.object({
  path: z.string().min(1),
  label: z.string().optional(),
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
  kind: AudioKindSchema.optional()
});
export type AudioAssetObject = z.infer<typeof AudioAssetObjectSchema>;

export const AudioAssetEntrySchema = z.union([
  z.string().min(1),
  AudioAssetObjectSchema
]);
export type AudioAssetEntry = z.infer<typeof AudioAssetEntrySchema>;

export const CharacterAssetSchema = z.object({
  name: z.string().min(1),
  themeColor: z.string().optional(),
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

export const ProjectConfigSchema = z.object({
  schemaVersion: z.string().min(1),
  id: z.string().min(1),
  title: z.string().min(1),
  locale: z.string().default("ko-KR"),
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
  /** Reserved for v0.2 hidden parameters (empty object in v0.1). */
  variables: z.record(z.string(), z.unknown()).default({})
});
export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;

export const CharacterSlotSchema = z.enum(["left", "center", "right"]);
export type CharacterSlot = z.infer<typeof CharacterSlotSchema>;

export const CharacterPlacementSchema = z.object({
  id: z.string().min(1),
  expression: z.string().min(1),
  slot: CharacterSlotSchema.default("center")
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
  targetNodeId: z.string().min(1)
});
export type BranchChoice = z.infer<typeof BranchChoiceSchema>;

export const SceneNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal("scene"),
  title: z.string().min(1),
  chapter: z.string().optional(),
  sceneRef: z.string().min(1),
  nextNodeId: z.string().min(1),
  position: PositionSchema.optional()
});
export type SceneNode = z.infer<typeof SceneNodeSchema>;

export const BranchNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal("branch"),
  title: z.string().min(1),
  chapter: z.string().optional(),
  prompt: z.string().min(1),
  stageSnapshot: StageSnapshotSchema.optional(),
  choices: z.array(BranchChoiceSchema),
  position: PositionSchema.optional()
});
export type BranchNode = z.infer<typeof BranchNodeSchema>;

export const EndingTypeSchema = z.enum(["game_over", "ending"]);
export type EndingType = z.infer<typeof EndingTypeSchema>;

export const EndingNodeSchema = z.object({
  id: z.string().min(1),
  type: z.literal("ending"),
  title: z.string().min(1),
  chapter: z.string().optional(),
  endingType: EndingTypeSchema,
  endingCode: z.string().min(1),
  sceneRef: z.string().min(1),
  position: PositionSchema.optional()
});
export type EndingNode = z.infer<typeof EndingNodeSchema>;

export const GraphNodeSchema = z.discriminatedUnion("type", [
  SceneNodeSchema,
  BranchNodeSchema,
  EndingNodeSchema
]);
export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const StoryGraphSchema = z.object({
  schemaVersion: z.string().min(1),
  startNodeId: z.string().min(1),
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
  type: z.literal("vn"),
  bg: z.string().min(1).nullable().optional(),
  bgm: z.string().min(1).nullable().optional(),
  speaker: z.string().nullable().optional(),
  speakerCharacterId: z.string().min(1).nullable().optional(),
  characters: z.array(CharacterPlacementSchema).optional(),
  clearCharacters: z.boolean().optional(),
  text: z.string(),
  sfx: z.string().min(1).optional()
});
export type VnBeat = z.infer<typeof VnBeatSchema>;

export const CutsceneFullscreenBeatSchema = z.object({
  type: z.literal("cutscene"),
  mode: z.literal("fullscreen_cg"),
  image: z.string().min(1),
  transition: TransitionTypeSchema.default("fade"),
  caption: z.string().optional(),
  sfx: z.string().min(1).optional()
});
export type CutsceneFullscreenBeat = z.infer<typeof CutsceneFullscreenBeatSchema>;

export const CutscenePanelSequenceBeatSchema = z.object({
  type: z.literal("cutscene"),
  mode: z.literal("panel_sequence"),
  transition: TransitionTypeSchema.default("fade"),
  panels: z.array(PanelItemSchema),
  sfx: z.string().min(1).optional()
});
export type CutscenePanelSequenceBeat = z.infer<typeof CutscenePanelSequenceBeatSchema>;

export const AudioBeatSchema = z.object({
  type: z.literal("audio"),
  bgm: z.string().min(1).nullable().optional(),
  sfx: z.string().min(1).optional(),
  fadeMs: z.number().nonnegative().optional()
});
export type AudioBeat = z.infer<typeof AudioBeatSchema>;

export const WaitBeatSchema = z.object({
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

export const StoryBundleSchema = z.object({
  project: ProjectConfigSchema,
  graph: StoryGraphSchema,
  scenes: z.record(z.string(), SceneFileSchema)
});
export type StoryBundle = z.infer<typeof StoryBundleSchema>;

// ---------- Runtime State Types ----------

export interface StageState {
  bg: string | null;
  bgm: string | null;
  characters: CharacterPlacement[];
}

export interface BranchStackFrame {
  branchNodeId: string;
  chosenChoiceId: string;
  stageSnapshot: StageState;
  variablesSnapshot: Record<string, unknown>;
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
  variables: Record<string, unknown>;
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
  | { type: "RESET_RUN" };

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
