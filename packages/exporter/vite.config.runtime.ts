import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

/**
 * Builds the game-agnostic standalone web player runtime as a self-contained
 * IIFE (`runtime.js` + `runtime.css`) with zero editor code and zero game data.
 * Because it is an IIFE (not ES modules) and reads `window.__BRANCHCUT_BUNDLE__`,
 * exported games run both on static web hosts (itch.io, GitHub Pages, Netlify)
 * AND directly via double-clicking `index.html` (`file://`).
 */
export default defineConfig({
  plugins: [react()],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production")
  },
  resolve: {
    alias: {
      "@branchcut/core": path.resolve(__dirname, "../core/src/index.ts"),
      "@branchcut/player/styles.css": path.resolve(__dirname, "../player/src/styles.css"),
      "@branchcut/player": path.resolve(__dirname, "../player/src/index.ts")
    }
  },
  build: {
    outDir: path.resolve(__dirname, "dist/web-runtime"),
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(__dirname, "runtime-web/src/main.tsx"),
      name: "BranchCutStandaloneRuntime",
      formats: ["iife"],
      fileName: () => "runtime.js"
    },
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith(".css")) {
            return "runtime.css";
          }
          return "asset-[name][extname]";
        }
      }
    }
  }
});
