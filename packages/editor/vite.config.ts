import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { branchcutWorkspacePlugin } from "./workspacePlugin.js";

const REPO_ROOT = path.resolve(__dirname, "../..");

export default defineConfig({
  plugins: [react(), branchcutWorkspacePlugin(REPO_ROOT)],
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: {
      "@branchcut/core": path.resolve(__dirname, "../core/src/index.ts"),
      "@branchcut/player/styles.css": path.resolve(__dirname, "../player/src/styles.css"),
      "@branchcut/player": path.resolve(__dirname, "../player/src/index.ts")
    }
  },
  server: {
    port: 5179,
    fs: {
      allow: [REPO_ROOT]
    }
  }
});
