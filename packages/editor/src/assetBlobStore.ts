export const LARGE_ASSET_BYTES = 2 * 1024 * 1024; // 2MB warning threshold

const DB_NAME = "branchcut-asset-blobs-v1";
const STORE_NAME = "blobs";

interface StoredBlobRecord {
  key: string;
  projectId: string;
  relativePath: string;
  blob: Blob;
  size: number;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
          store.createIndex("projectId", "projectId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function putAssetBlob(
  projectId: string,
  relativePath: string,
  blob: Blob
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const record: StoredBlobRecord = {
        key: `${projectId}::${relativePath}`,
        projectId,
        relativePath,
        blob,
        size: blob.size
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadProjectAssetBlobs(projectId: string): Promise<{
  blobs: Record<string, Blob>;
  urls: Record<string, string>;
  sizes: Record<string, number>;
}> {
  const db = await openDb();
  if (!db) return { blobs: {}, urls: {}, sizes: {} };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const idx = store.index("projectId");
      const req = idx.getAll(IDBKeyRange.only(projectId));
      req.onsuccess = () => {
        const records = (req.result as StoredBlobRecord[]) ?? [];
        const blobs: Record<string, Blob> = {};
        const urls: Record<string, string> = {};
        const sizes: Record<string, number> = {};
        for (const rec of records) {
          blobs[rec.relativePath] = rec.blob;
          urls[rec.relativePath] = URL.createObjectURL(rec.blob);
          sizes[rec.relativePath] = rec.size;
        }
        resolve({ blobs, urls, sizes });
      };
      req.onerror = () => resolve({ blobs: {}, urls: {}, sizes: {} });
    } catch {
      resolve({ blobs: {}, urls: {}, sizes: {} });
    }
  });
}

export async function deleteAssetBlob(
  projectId: string,
  relativePath: string
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(`${projectId}::${relativePath}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
