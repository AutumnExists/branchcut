import React, { useMemo, useState } from "react";
import {
  BrowserStorageAdapter,
  migrateBundle,
  type StoryBundle
} from "@branchcut/core";
import { BranchCutPlayer } from "@branchcut/player";
import { Play, Trophy, RotateCcw, BookOpen } from "lucide-react";

declare global {
  interface Window {
    __BRANCHCUT_BUNDLE__?: unknown;
  }
}

export const StandaloneApp: React.FC = () => {
  const bundle: StoryBundle | null = useMemo(() => {
    if (!window.__BRANCHCUT_BUNDLE__) return null;
    return migrateBundle(window.__BRANCHCUT_BUNDLE__);
  }, []);

  if (!bundle) {
    return (
      <div className="bcs-title-screen">
        <div className="bcs-title-card">
          <h1 className="bcs-title">Story data not found</h1>
          <p className="bcs-tagline">
            <code>story-data.js</code> could not be loaded. Make sure all exported
            files remain in the same folder.
          </p>
        </div>
      </div>
    );
  }

  return <StandaloneGameShell bundle={bundle} />;
};

const StandaloneGameShell: React.FC<{ bundle: StoryBundle }> = ({ bundle }) => {
  const storage = useMemo(
    () => new BrowserStorageAdapter(undefined, `bc_game_${bundle.project.id}`),
    [bundle.project.id]
  );
  const [started, setStarted] = useState(false);
  const [sessionKey, setSessionKey] = useState(0);

  const endingNodes = useMemo(
    () =>
      bundle.graph.nodes
        .filter((n) => n.type === "ending" && n.endingType === "ending")
        .sort((a, b) => {
          const ac = a.type === "ending" ? a.endingCode : a.id;
          const bc = b.type === "ending" ? b.endingCode : b.id;
          return ac.localeCompare(bc, "en", { numeric: true });
        }),
    [bundle]
  );

  const gameOverCount = useMemo(
    () =>
      bundle.graph.nodes.filter(
        (n) => n.type === "ending" && n.endingType === "game_over"
      ).length,
    [bundle]
  );

  const meta = storage.loadMeta(bundle.project.id);
  const unlockedEndings = meta?.unlockedEndings ?? [];

  if (started) {
    return (
      <div className="bcs-shell">
        <BranchCutPlayer
          key={sessionKey}
          bundle={bundle}
          storage={storage}
          resolveAssetUrl={(rel) => `./${rel.replace(/^\/+/, "")}`}
          onClose={() => setStarted(false)}
        />
      </div>
    );
  }

  return (
    <div className="bcs-title-screen">
      <div className="bcs-title-card">
        <div className="bcs-eyebrow">POWERED BY BRANCHCUT · STANDALONE EDITION</div>
        <h1 className="bcs-title">{bundle.project.title}</h1>
        <p className="bcs-tagline">
          {bundle.graph.nodes.length}개 노드 · {endingNodes.length}종 엔딩
          {gameOverCount > 0 ? ` · ${gameOverCount}종 함정 분기` : ""}
        </p>

        <div className="bcs-actions">
          <button
            type="button"
            className="bcs-btn bcs-btn-primary"
            onClick={() => {
              setSessionKey((k) => k + 1);
              setStarted(true);
            }}
          >
            <Play size={16} /> 플레이 시작
          </button>
          {meta && (
            <button
              type="button"
              className="bcs-btn bcs-btn-ghost"
              onClick={() => {
                if (window.confirm("엔딩 도감과 분기 지도 기록을 모두 초기화할까요?")) {
                  storage.clearAll(bundle.project.id);
                  setSessionKey((k) => k + 1);
                }
              }}
            >
              <RotateCcw size={15} /> 기록 초기화
            </button>
          )}
        </div>

        {endingNodes.length > 0 && (
          <div className="bcs-gallery">
            <div className="bcs-gallery-head">
              <span>
                <Trophy size={14} /> 엔딩 도감 ({unlockedEndings.length} /{" "}
                {endingNodes.length})
              </span>
              <span>
                <BookOpen size={14} /> 분기 지도 지원
              </span>
            </div>
            <div className="bcs-ending-grid">
              {endingNodes.map((en) => {
                const unlocked =
                  en.type === "ending" && unlockedEndings.includes(en.endingCode);
                return (
                  <div
                    key={en.id}
                    className={`bcs-ending-chip ${unlocked ? "bcs-ending-unlocked" : ""}`}
                  >
                    <span className="bcs-ending-code">
                      {en.type === "ending" ? en.endingCode : en.id}
                    </span>
                    <span className="bcs-ending-name">
                      {unlocked ? en.title : "???"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
