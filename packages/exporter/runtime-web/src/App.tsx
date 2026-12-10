import React, { useMemo } from "react";
import {
  BrowserStorageAdapter,
  migrateBundle,
  type StoryBundle
} from "@branchcut/core";
import { BranchCutGame } from "@branchcut/player";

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
  return <BranchCutGame bundle={bundle} storage={storage} resolveAssetUrl={resolveExportedAsset} />;
};

const resolveExportedAsset = (rel: string) => `./${rel.replace(/^\/+/, "")}`;
