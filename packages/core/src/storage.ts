import type { MetaSave, RunSession } from "./types.js";

/**
 * Injectable persistence interface separating permanent MetaSave from transient RunSession.
 * `commitMetaAtomic` is reserved as the v0.2 anti-savescum hook for retry-limited runs.
 */
export interface SaveStorageAdapter {
  loadMeta(projectId: string): MetaSave | null;
  saveMeta(meta: MetaSave): void;
  commitMetaAtomic(meta: MetaSave): void;
  loadRun(projectId: string): RunSession | null;
  saveRun(projectId: string, run: RunSession): void;
  clearRun(projectId: string): void;
  clearAll(projectId: string): void;
}

export class MemoryStorageAdapter implements SaveStorageAdapter {
  private metas = new Map<string, MetaSave>();
  private runs = new Map<string, RunSession>();

  loadMeta(projectId: string): MetaSave | null {
    const raw = this.metas.get(projectId);
    return raw ? JSON.parse(JSON.stringify(raw)) : null;
  }

  saveMeta(meta: MetaSave): void {
    this.metas.set(meta.projectId, JSON.parse(JSON.stringify(meta)));
  }

  commitMetaAtomic(meta: MetaSave): void {
    this.saveMeta(meta);
  }

  loadRun(projectId: string): RunSession | null {
    const raw = this.runs.get(projectId);
    return raw ? JSON.parse(JSON.stringify(raw)) : null;
  }

  saveRun(projectId: string, run: RunSession): void {
    this.runs.set(projectId, JSON.parse(JSON.stringify(run)));
  }

  clearRun(projectId: string): void {
    this.runs.delete(projectId);
  }

  clearAll(projectId: string): void {
    this.metas.delete(projectId);
    this.runs.delete(projectId);
  }
}

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class BrowserStorageAdapter implements SaveStorageAdapter {
  private readonly prefix: string;
  private readonly backing: KeyValueStorageLike | null;

  constructor(backing?: KeyValueStorageLike | null, prefix = "branchcut") {
    this.prefix = prefix;
    if (backing !== undefined) {
      this.backing = backing;
    } else {
      const g = globalThis as unknown as { localStorage?: KeyValueStorageLike };
      this.backing = g.localStorage ?? null;
    }
  }

  private metaKey(projectId: string): string {
    return `${this.prefix}:${projectId}:meta:v1`;
  }

  private runKey(projectId: string): string {
    return `${this.prefix}:${projectId}:run:v1`;
  }

  loadMeta(projectId: string): MetaSave | null {
    if (!this.backing) return null;
    try {
      const raw = this.backing.getItem(this.metaKey(projectId));
      return raw ? (JSON.parse(raw) as MetaSave) : null;
    } catch {
      return null;
    }
  }

  saveMeta(meta: MetaSave): void {
    if (!this.backing) return;
    try {
      this.backing.setItem(this.metaKey(meta.projectId), JSON.stringify(meta));
    } catch {
      // Storage quota exceeded or restricted mode; keep runtime resilient
    }
  }

  commitMetaAtomic(meta: MetaSave): void {
    this.saveMeta(meta);
  }

  loadRun(projectId: string): RunSession | null {
    if (!this.backing) return null;
    try {
      const raw = this.backing.getItem(this.runKey(projectId));
      return raw ? (JSON.parse(raw) as RunSession) : null;
    } catch {
      return null;
    }
  }

  saveRun(projectId: string, run: RunSession): void {
    if (!this.backing) return;
    try {
      this.backing.setItem(this.runKey(projectId), JSON.stringify(run));
    } catch {
      // Ignore quota errors
    }
  }

  clearRun(projectId: string): void {
    if (!this.backing) return;
    try {
      this.backing.removeItem(this.runKey(projectId));
    } catch {
      // Ignore
    }
  }

  clearAll(projectId: string): void {
    if (!this.backing) return;
    try {
      this.backing.removeItem(this.metaKey(projectId));
      this.backing.removeItem(this.runKey(projectId));
    } catch {
      // Ignore
    }
  }
}
