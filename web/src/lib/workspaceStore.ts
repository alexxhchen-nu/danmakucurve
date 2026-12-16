import type {
  AnalyzeResponse,
  BatchAnalyzeResponse,
  CompareVideoSlot,
  CustomTaxonomyRow,
  DiscoverResponse,
  SourceType,
} from "../types";
import { sanitizeStem } from "../utils/export";

export type WorkspaceViewKind = "single" | "compare" | "batch";

export interface WorkspaceSnapshot {
  schema: "danmakucurve.workspace.v1";
  id: string;
  kind: WorkspaceViewKind;
  title: string;
  subtitle: string;
  updatedAt: number;
  sourceType: SourceType;
  sampleId: string;
  bilibiliUrl: string;
  taxonomyId: string;
  customRows: CustomTaxonomyRow[];
  result: AnalyzeResponse | null;
  compareSlots: CompareVideoSlot[];
  compareMode: boolean;
  activeCompareSlotId: string | null;
  batchResult: BatchAnalyzeResponse | null;
  batchDrilldownActive: boolean;
  discoveryResult: DiscoverResponse | null;
}

const DB_NAME = "danmakucurve_studio_v1";
const DB_VERSION = 1;
const STORE_WORKSPACES = "workspaces";
const STORE_META = "meta";
const META_ACTIVE_KEY = "activeWorkspaceId";
const MAX_STORED_WORKSPACES = 12;
const CHANNEL_NAME = "danmakucurve_workspaces_sync_v1";

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function buildDeterministicWorkspaceId(
  kind: WorkspaceViewKind,
  signature: string
): string {
  const h1 = fnv1a32(signature, 0x811c9dc5).toString(16).padStart(8, "0");
  const h2 = fnv1a32(`${kind}:${signature}`, 0x9e3779b9)
    .toString(16)
    .padStart(8, "0")
    .slice(0, 4);
  return `ws-${kind}-${h1}${h2}`;
}

function notifyWorkspaceChange(): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.postMessage({ type: "changed" });
    ch.close();
  } catch {
    // Ignore BroadcastChannel errors
  }
}

export function subscribeWorkspaceStoreChanges(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return () => {};
  }
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = () => {
      onChange();
    };
    return () => {
      try {
        ch.close();
      } catch {
        // Ignore
      }
    };
  } catch {
    return () => {};
  }
}

let _dbPromise: Promise<IDBDatabase | null> | null = null;

function openWorkspaceDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window) || !window.indexedDB) {
    return Promise.resolve(null);
  }
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_WORKSPACES)) {
          db.createObjectStore(STORE_WORKSPACES, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        _dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      _dbPromise = null;
      resolve(null);
    }
  });
  return _dbPromise;
}

function requestPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function listRecentWorkspaces(): Promise<WorkspaceSnapshot[]> {
  try {
    const db = await openWorkspaceDb();
    if (!db) return [];
    const tx = db.transaction(STORE_WORKSPACES, "readonly");
    const rows = (await requestPromise(
      tx.objectStore(STORE_WORKSPACES).getAll()
    )) as WorkspaceSnapshot[];
    await txDone(tx);
    return (rows || [])
      .filter((r) => r && r.schema === "danmakucurve.workspace.v1")
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export async function getWorkspaceSnapshotById(
  id: string
): Promise<WorkspaceSnapshot | null> {
  if (!id) return null;
  try {
    const db = await openWorkspaceDb();
    if (!db) return null;
    const tx = db.transaction(STORE_WORKSPACES, "readonly");
    const row = (await requestPromise(
      tx.objectStore(STORE_WORKSPACES).get(id)
    )) as WorkspaceSnapshot | undefined;
    await txDone(tx);
    return row && row.schema === "danmakucurve.workspace.v1" ? row : null;
  } catch {
    return null;
  }
}

export async function setActiveWorkspaceId(id: string | null): Promise<void> {
  try {
    const db = await openWorkspaceDb();
    if (!db) return;
    const tx = db.transaction(STORE_META, "readwrite");
    const store = tx.objectStore(STORE_META);
    if (id) {
      store.put({ key: META_ACTIVE_KEY, value: id });
    } else {
      store.delete(META_ACTIVE_KEY);
    }
    await txDone(tx);
  } catch {
    // Ignore storage failures
  }
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; message?: string };
  return (
    e.name === "QuotaExceededError" ||
    Boolean(e.message && e.message.toLowerCase().includes("quota"))
  );
}

async function writeWorkspaceToDb(
  db: IDBDatabase,
  snap: WorkspaceSnapshot
): Promise<void> {
  const tx = db.transaction([STORE_WORKSPACES, STORE_META], "readwrite");
  const wsStore = tx.objectStore(STORE_WORKSPACES);
  const metaStore = tx.objectStore(STORE_META);

  wsStore.put(snap);
  metaStore.put({ key: META_ACTIVE_KEY, value: snap.id });

  const all = (await requestPromise(wsStore.getAll())) as WorkspaceSnapshot[];
  if (Array.isArray(all) && all.length > MAX_STORED_WORKSPACES) {
    const sorted = [...all].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    for (const stale of sorted.slice(MAX_STORED_WORKSPACES)) {
      if (stale?.id && stale.id !== snap.id) {
        wsStore.delete(stale.id);
      }
    }
  }
  await txDone(tx);
}

async function evictOldestHalf(db: IDBDatabase, keepId: string): Promise<void> {
  const tx = db.transaction(STORE_WORKSPACES, "readwrite");
  const wsStore = tx.objectStore(STORE_WORKSPACES);
  const all = (await requestPromise(wsStore.getAll())) as WorkspaceSnapshot[];
  const candidates = (all || [])
    .filter((item) => item?.id && item.id !== keepId)
    .sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
  if (candidates.length > 0) {
    const evictCount = Math.max(1, Math.ceil(candidates.length / 2));
    for (const item of candidates.slice(0, evictCount)) {
      wsStore.delete(item.id);
    }
  }
  await txDone(tx);
}

export async function saveWorkspaceSnapshot(snap: WorkspaceSnapshot): Promise<void> {
  try {
    const db = await openWorkspaceDb();
    if (!db) return;
    try {
      await writeWorkspaceToDb(db, snap);
    } catch (writeErr) {
      if (!isQuotaExceededError(writeErr)) throw writeErr;
      await evictOldestHalf(db, snap.id);
      await writeWorkspaceToDb(db, snap);
    }
    notifyWorkspaceChange();
  } catch {
    // Ignore IndexedDB quota/availability errors
  }
}

export async function loadActiveWorkspace(): Promise<WorkspaceSnapshot | null> {
  try {
    const db = await openWorkspaceDb();
    if (!db) return null;
    const tx = db.transaction([STORE_META, STORE_WORKSPACES], "readonly");
    const metaRow = (await requestPromise(
      tx.objectStore(STORE_META).get(META_ACTIVE_KEY)
    )) as { key: string; value?: string } | undefined;
    const activeId = metaRow?.value;
    if (!activeId) {
      await txDone(tx);
      return null;
    }
    const snap = (await requestPromise(
      tx.objectStore(STORE_WORKSPACES).get(activeId)
    )) as WorkspaceSnapshot | undefined;
    await txDone(tx);
    return snap && snap.schema === "danmakucurve.workspace.v1" ? snap : null;
  } catch {
    return null;
  }
}

export async function deleteWorkspaceSnapshot(id: string): Promise<void> {
  if (!id) return;
  try {
    const db = await openWorkspaceDb();
    if (!db) return;
    const tx = db.transaction([STORE_WORKSPACES, STORE_META], "readwrite");
    const wsStore = tx.objectStore(STORE_WORKSPACES);
    const metaStore = tx.objectStore(STORE_META);
    wsStore.delete(id);
    const metaRow = (await requestPromise(
      metaStore.get(META_ACTIVE_KEY)
    )) as { key: string; value?: string } | undefined;
    if (metaRow?.value === id) {
      metaStore.delete(META_ACTIVE_KEY);
    }
    await txDone(tx);
    notifyWorkspaceChange();
  } catch {
    // Ignore
  }
}

export async function clearAllWorkspaces(): Promise<void> {
  try {
    const db = await openWorkspaceDb();
    if (!db) return;
    const tx = db.transaction([STORE_WORKSPACES, STORE_META], "readwrite");
    tx.objectStore(STORE_WORKSPACES).clear();
    tx.objectStore(STORE_META).delete(META_ACTIVE_KEY);
    await txDone(tx);
    notifyWorkspaceChange();
  } catch {
    // Ignore
  }
}

export function exportWorkspaceSnapshotFile(snap: WorkspaceSnapshot): void {
  const stem = sanitizeStem(snap.title || "danmakucurve", "danmakucurve");
  const json = JSON.stringify(snap, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${stem}.dcurve.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function validateWorkspaceSnapshotObject(
  parsed: unknown,
  fallbackTitle = "Shared Workspace"
): WorkspaceSnapshot {
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid workspace snapshot format");
  }
  const obj = parsed as Partial<WorkspaceSnapshot>;
  if (obj.schema !== "danmakucurve.workspace.v1") {
    throw new Error("Unsupported snapshot schema (expected danmakucurve.workspace.v1)");
  }
  if (obj.kind !== "single" && obj.kind !== "compare" && obj.kind !== "batch") {
    throw new Error("Invalid workspace kind");
  }
  const hasCompare = Array.isArray(obj.compareSlots) && obj.compareSlots.length > 0;
  if (!obj.result && !obj.batchResult && !hasCompare) {
    throw new Error("Snapshot contains no analysis data");
  }

  return {
    schema: "danmakucurve.workspace.v1",
    id: typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : `ws-${Date.now()}`,
    kind: obj.kind,
    title:
      typeof obj.title === "string" && obj.title.trim() ? obj.title : fallbackTitle,
    subtitle: typeof obj.subtitle === "string" ? obj.subtitle : "",
    updatedAt: typeof obj.updatedAt === "number" ? obj.updatedAt : Date.now(),
    sourceType: obj.sourceType || "bilibili",
    sampleId: typeof obj.sampleId === "string" ? obj.sampleId : "sample_cat_house",
    bilibiliUrl: typeof obj.bilibiliUrl === "string" ? obj.bilibiliUrl : "",
    taxonomyId: typeof obj.taxonomyId === "string" ? obj.taxonomyId : "zh_danmaku_5",
    customRows: Array.isArray(obj.customRows) ? obj.customRows : [],
    result: obj.result || null,
    compareSlots: Array.isArray(obj.compareSlots) ? obj.compareSlots : [],
    compareMode: Boolean(obj.compareMode),
    activeCompareSlotId: obj.activeCompareSlotId || null,
    batchResult: obj.batchResult || null,
    batchDrilldownActive: Boolean(obj.batchDrilldownActive),
    discoveryResult: obj.discoveryResult || null,
  };
}

export async function parseWorkspaceSnapshotFile(
  file: File
): Promise<WorkspaceSnapshot> {
  const rawText = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Invalid JSON file");
  }
  return validateWorkspaceSnapshotObject(parsed, file.name);
}
