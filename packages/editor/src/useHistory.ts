import { useCallback, useEffect, useState } from "react";
import { migrateBundle, type StoryBundle } from "@branchcut/core";

const MAX_HISTORY = 50;
const DRAFT_KEY = "branchcut:editor:draft:v1";

interface HistoryState {
  past: StoryBundle[];
  present: StoryBundle;
  future: StoryBundle[];
}

export function loadSavedDraft(): StoryBundle | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    return migrateBundle(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function clearSavedDraft(): void {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

export function useBundleHistory(initial: StoryBundle) {
  const [history, setHistory] = useState<HistoryState>({
    past: [],
    present: initial,
    future: []
  });
  const [dirty, setDirty] = useState(false);

  // Auto-save working draft to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(history.present));
    } catch {
      // ignore quota errors
    }
  }, [history.present]);

  const commit = useCallback((updater: (prev: StoryBundle) => StoryBundle) => {
    setHistory((h) => {
      const next = updater(h.present);
      if (next === h.present) return h;
      const past = [...h.past, h.present].slice(-MAX_HISTORY);
      return { past, present: next, future: [] };
    });
    setDirty(true);
  }, []);

  const replaceWithoutHistory = useCallback((next: StoryBundle) => {
    setHistory({ past: [], present: next, future: [] });
    setDirty(false);
  }, []);

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const previous = h.past[h.past.length - 1]!;
      return {
        past: h.past.slice(0, -1),
        present: previous,
        future: [h.present, ...h.future].slice(0, MAX_HISTORY)
      };
    });
    setDirty(true);
  }, []);

  const redo = useCallback(() => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0]!;
      return {
        past: [...h.past, h.present].slice(-MAX_HISTORY),
        present: next,
        future: h.future.slice(1)
      };
    });
    setDirty(true);
  }, []);

  // Keyboard shortcuts: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (
        (e.key.toLowerCase() === "z" && e.shiftKey) ||
        e.key.toLowerCase() === "y"
      ) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo]);

  return {
    bundle: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    dirty,
    markClean: () => setDirty(false),
    commit,
    replaceWithoutHistory,
    undo,
    redo
  };
}
