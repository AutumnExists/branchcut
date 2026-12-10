import React, { useState } from "react";
import {
  getImageAssetPath,
  resumeFromRun,
  type RunSession,
  type SaveStorageAdapter,
  type StoryBundle
} from "@branchcut/core";
import { Lock, RotateCcw } from "lucide-react";
import type { AssetUrlResolver } from "./audio.js";
import { BranchCutPlayer } from "./BranchCutPlayer.js";
import { FlowchartModal } from "./FlowchartModal.js";

export interface BranchCutGameProps {
  bundle: StoryBundle;
  storage: SaveStorageAdapter;
  resolveAssetUrl?: AssetUrlResolver;
  /** Disable the typewriter (tests). */
  instantText?: boolean;
}

type Launch =
  | { kind: "new" }
  | { kind: "continue"; run: RunSession }
  | { kind: "jump"; nodeId: string }
  | { kind: "replay"; nodeId: string; storage: SaveStorageAdapter };

const identityUrl: AssetUrlResolver = (p) => p;

/** Meta is saved as usual; the run is not while it is still on the replayed ending, so Continue survives. */
function replayStorage(storage: SaveStorageAdapter, endingNodeId: string): SaveStorageAdapter {
  return {
    loadMeta: (id) => storage.loadMeta(id),
    saveMeta: (meta) => storage.saveMeta(meta),
    commitMetaAtomic: (meta) => storage.commitMetaAtomic(meta),
    loadRun: (id) => storage.loadRun(id),
    saveRun: (id, run) => {
      if (run.currentNodeId !== endingNodeId) storage.saveRun(id, run);
    },
    clearRun: (id) => storage.clearRun(id),
    clearAll: (id) => storage.clearAll(id)
  };
}

/**
 * A released game: title screen (title art, New Game / Continue / Extra) in front of the player.
 * Continue resumes at the last branch point of the saved run; Extra is the branch map, from which
 * visited branches restart and seen story endings replay.
 */
export const BranchCutGame: React.FC<BranchCutGameProps> = ({
  bundle,
  storage,
  resolveAssetUrl = identityUrl,
  instantText = false
}) => {
  const projectId = bundle.project.id;
  const [launch, setLaunch] = useState<Launch | null>(null);
  const [session, setSession] = useState(0);
  const [extraOpen, setExtraOpen] = useState(false);
  const [, setResetCount] = useState(0);

  if (launch) {
    return (
      <BranchCutPlayer
        key={session}
        bundle={bundle}
        storage={launch.kind === "replay" ? launch.storage : storage}
        resolveAssetUrl={resolveAssetUrl}
        instantText={instantText}
        resumeRun={launch.kind === "continue" ? launch.run : undefined}
        initialNodeId={launch.kind === "jump" || launch.kind === "replay" ? launch.nodeId : undefined}
        onClose={() => setLaunch(null)}
      />
    );
  }

  // Read storage on every title render: the player may have just written to it.
  const meta = storage.loadMeta(projectId);
  const savedRun = storage.loadRun(projectId);
  const canContinue = savedRun !== null && resumeFromRun(bundle, meta, savedRun) !== null;
  const extraUnlocked = Boolean(meta?.unlockedFlowchart);
  const showExtra = bundle.project.titleScreen?.showExtra ?? true;
  const imageId = bundle.project.titleScreen?.image;
  const imagePath = imageId ? getImageAssetPath(bundle.project.assets.cutscenes[imageId]) : null;

  const start = (next: Launch) => {
    // Any new run replaces the saved one, so Continue would be lost.
    if (
      next.kind !== "continue" &&
      next.kind !== "replay" &&
      canContinue &&
      !window.confirm("이어하기 기록이 있습니다. 새로 시작하면 이어하기 위치가 사라집니다. 계속할까요?")
    ) {
      return;
    }
    setExtraOpen(false);
    setSession((k) => k + 1);
    setLaunch(next);
  };

  return (
    <div className="bc-title-screen" translate="no">
      <div className="bc-title-stage">
        {imagePath && (
          <img className="bc-title-art" src={resolveAssetUrl(imagePath)} alt="" draggable={false} />
        )}
        <div className="bc-title-shade" />
        {/* With title art the logo is in the picture; the name stays for screen readers. */}
        <h1 className={imagePath ? "bc-title-name bc-sr-only" : "bc-title-name"}>
          {bundle.project.title}
        </h1>
        <nav className="bc-title-menu" aria-label="타이틀 메뉴">
          <button type="button" className="bc-title-item" onClick={() => start({ kind: "new" })}>
            New Game
          </button>
          <button
            type="button"
            className="bc-title-item"
            disabled={!canContinue}
            onClick={() => savedRun && start({ kind: "continue", run: savedRun })}
          >
            Continue
          </button>
          {showExtra && (
            <button
              type="button"
              className="bc-title-item"
              disabled={!extraUnlocked}
              onClick={() => setExtraOpen(true)}
            >
              {!extraUnlocked && <Lock size={14} aria-hidden="true" />}
              Extra
              {!extraUnlocked && <span className="bc-title-item-hint">첫 엔딩 후 해금</span>}
            </button>
          )}
        </nav>
        {meta && (
          <button
            type="button"
            className="bc-title-reset"
            onClick={() => {
              if (window.confirm("엔딩, 분기 지도, 이어하기 기록을 모두 지울까요? 되돌릴 수 없습니다.")) {
                storage.clearAll(projectId);
                setResetCount((n) => n + 1);
              }
            }}
          >
            <RotateCcw size={12} aria-hidden="true" /> 기록 초기화
          </button>
        )}
      </div>

      {showExtra && extraOpen && meta && (
        <FlowchartModal
          bundle={bundle}
          meta={meta}
          currentNodeId=""
          onJumpToNode={(nodeId) => {
            const node = bundle.graph.nodes.find((n) => n.id === nodeId);
            if (nodeId === bundle.graph.startNodeId) start({ kind: "new" });
            else if (node?.type === "ending") {
              start({ kind: "replay", nodeId, storage: replayStorage(storage, nodeId) });
            }
            else start({ kind: "jump", nodeId });
          }}
          onClose={() => setExtraOpen(false)}
        />
      )}
    </div>
  );
};
