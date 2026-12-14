import type { FieldExecutionRecord } from '../types/logistics';
import {
  buildOfflineDraftKey,
  type LocalFieldDraftRecord,
  type OfflineSyncTask,
} from '../utils/offlineSyncEngine';

const DB_NAME = 'vigiaops_offline_v1';
const DB_VERSION = 1;
const STORE_DRAFTS = 'field_drafts';
const STORE_QUEUE = 'sync_queue';

const FALLBACK_DRAFTS_KEY = 'vigiaops_offline_drafts_fallback_v1';
const FALLBACK_QUEUE_KEY = 'vigiaops_offline_queue_fallback_v1';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
            db.createObjectStore(STORE_DRAFTS, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_QUEUE)) {
            db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

function readFallbackMap<T>(storageKey: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, T>;
  } catch {
    return {};
  }
}

function writeFallbackMap<T>(storageKey: string, map: Record<string, T>): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Quota exceeded in fallback storage; fail gracefully
  }
}

export async function saveLocalFieldDraft(
  companyId: string,
  workOrderId: string,
  record: FieldExecutionRecord
): Promise<LocalFieldDraftRecord> {
  const entry: LocalFieldDraftRecord = {
    key: buildOfflineDraftKey(companyId, workOrderId),
    companyId,
    workOrderId,
    savedAt: new Date().toISOString(),
    record,
  };
  const db = await openOfflineDb();
  if (!db) {
    const map = readFallbackMap<LocalFieldDraftRecord>(FALLBACK_DRAFTS_KEY);
    map[entry.key] = entry;
    writeFallbackMap(FALLBACK_DRAFTS_KEY, map);
    return entry;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).put(entry);
      tx.oncomplete = () => resolve(entry);
      tx.onerror = () => resolve(entry);
    } catch {
      resolve(entry);
    }
  });
}

export async function loadLocalFieldDraft(
  companyId: string,
  workOrderId: string
): Promise<LocalFieldDraftRecord | null> {
  const key = buildOfflineDraftKey(companyId, workOrderId);
  const db = await openOfflineDb();
  if (!db) {
    const map = readFallbackMap<LocalFieldDraftRecord>(FALLBACK_DRAFTS_KEY);
    return map[key] ?? null;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readonly');
      const req = tx.objectStore(STORE_DRAFTS).get(key);
      req.onsuccess = () => resolve((req.result as LocalFieldDraftRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteLocalFieldDraft(
  companyId: string,
  workOrderId: string
): Promise<void> {
  const key = buildOfflineDraftKey(companyId, workOrderId);
  const db = await openOfflineDb();
  if (!db) {
    const map = readFallbackMap<LocalFieldDraftRecord>(FALLBACK_DRAFTS_KEY);
    delete map[key];
    writeFallbackMap(FALLBACK_DRAFTS_KEY, map);
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listLocalDraftKeys(): Promise<string[]> {
  const db = await openOfflineDb();
  if (!db) {
    return Object.keys(readFallbackMap<LocalFieldDraftRecord>(FALLBACK_DRAFTS_KEY));
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_DRAFTS, 'readonly');
      const req = tx.objectStore(STORE_DRAFTS).getAllKeys();
      req.onsuccess = () => resolve((req.result as IDBValidKey[]).map(String));
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function loadOfflineSyncQueue(): Promise<OfflineSyncTask[]> {
  const db = await openOfflineDb();
  if (!db) {
    return Object.values(readFallbackMap<OfflineSyncTask>(FALLBACK_QUEUE_KEY));
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve((req.result as OfflineSyncTask[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function persistOfflineSyncQueue(tasks: OfflineSyncTask[]): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    const map: Record<string, OfflineSyncTask> = {};
    for (const t of tasks) map[t.id] = t;
    writeFallbackMap(FALLBACK_QUEUE_KEY, map);
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      const store = tx.objectStore(STORE_QUEUE);
      store.clear();
      for (const task of tasks) {
        store.put(task);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
