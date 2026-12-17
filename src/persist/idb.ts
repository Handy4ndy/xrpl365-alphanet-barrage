/** Shared IndexedDB for cast wallets + lean Barrage runs. */

export const DB_NAME = "xrpl365_barrage_alpha";
export const DB_VERSION = 2;
export const STORE_WALLETS = "wallets";
export const STORE_RUNS = "runs";

let dbp: Promise<IDBDatabase> | null = null;

export const hasIdb = () => typeof indexedDB !== "undefined";

export function openBarrageDb(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_WALLETS)) {
        const s = db.createObjectStore(STORE_WALLETS, { keyPath: "address" });
        s.createIndex("laneId", "laneId");
        s.createIndex("name", "name");
      }
      if (!db.objectStoreNames.contains(STORE_RUNS)) {
        const r = db.createObjectStore(STORE_RUNS, { keyPath: "id" });
        r.createIndex("savedAt", "savedAt");
        r.createIndex("status", "status");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbp.catch(() => {
    dbp = null;
  });
  return dbp;
}

export const idbDone = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

export const idbReq = <T,>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export const idbAll = <T,>(req: IDBRequest<T[]>) =>
  new Promise<T[]>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
