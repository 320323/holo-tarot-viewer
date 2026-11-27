import type { EdgeFinish, HoloMode, ModeIntensityMap, StoredCardRecord } from "../types";

const DB_NAME = "HoloTarotDeckDB";
const DB_VERSION = 2;
const STORE_NAME = "cards";

export interface CardMetaPatch {
  name?: string;
  order?: number;
  holoMode?: HoloMode;
  intensity?: number;
  modeIntensities?: ModeIntensityMap;
  edgeFinish?: EdgeFinish;
}

function openDeckDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("IndexedDB not supported"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
      // v1 -> v2 结构向后兼容：保留现有记录，运行时按需把旧 dataUrl 迁移为 Blob
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function dbGetAllCards(): Promise<StoredCardRecord[]> {
  try {
    const db = await openDeckDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = ((req.result as StoredCardRecord[]) || []).sort((a, b) => {
          const orderDiff = (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER);
          if (orderDiff !== 0) return orderDiff;
          return (a.createdAt || 0) - (b.createdAt || 0);
        });
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function dbSaveCard(record: StoredCardRecord): Promise<void> {
  try {
    const db = await openDeckDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const payload: StoredCardRecord = {
        id: record.id,
        name: record.name,
        createdAt: record.createdAt,
        ...(record.imageBlob ? { imageBlob: record.imageBlob } : {}),
        ...(record.thumbBlob ? { thumbBlob: record.thumbBlob } : {}),
        ...(record.dataUrl && !record.imageBlob ? { dataUrl: record.dataUrl } : {}),
        ...(record.order !== undefined ? { order: record.order } : {}),
        ...(record.holoMode !== undefined ? { holoMode: record.holoMode } : {}),
        ...(record.intensity !== undefined ? { intensity: record.intensity } : {}),
        ...(record.modeIntensities !== undefined ? { modeIntensities: record.modeIntensities } : {}),
        ...(record.edgeFinish !== undefined ? { edgeFinish: record.edgeFinish } : {}),
      };
      tx.objectStore(STORE_NAME).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // 忽略持久化失败
  }
}

/**
 * 局部更新单张卡片元数据（保留原有的 imageBlob / thumbBlob 不重编码）
 */
export async function dbUpdateCardMeta(id: string, patch: CardMetaPatch): Promise<void> {
  try {
    const db = await openDeckDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredCardRecord | undefined;
        if (!existing) return;
        store.put({
          ...existing,
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.order !== undefined ? { order: patch.order } : {}),
          ...(patch.holoMode !== undefined ? { holoMode: patch.holoMode } : {}),
          ...(patch.intensity !== undefined ? { intensity: patch.intensity } : {}),
          ...(patch.modeIntensities !== undefined
            ? { modeIntensities: { ...(existing.modeIntensities ?? {}), ...patch.modeIntensities } }
            : {}),
          ...(patch.edgeFinish !== undefined ? { edgeFinish: patch.edgeFinish } : {}),
        });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // 忽略更新失败
  }
}

/**
 * 单事务批量更新卡片排序序号
 */
export async function dbSaveOrders(updates: Array<{ id: string; order: number }>): Promise<void> {
  if (updates.length === 0) return;
  try {
    const db = await openDeckDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      for (const { id, order } of updates) {
        const req = store.get(id);
        req.onsuccess = () => {
          const existing = req.result as StoredCardRecord | undefined;
          if (!existing) return;
          if (existing.order !== order) {
            store.put({ ...existing, order });
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // 忽略批量排序持久化失败
  }
}

export async function dbDeleteCard(id: string): Promise<void> {
  try {
    const db = await openDeckDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // 忽略删除失败
  }
}
