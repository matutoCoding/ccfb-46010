// ---------- IndexedDB 极简封装 ----------
import type { Project } from './types';

const DB_NAME = 'neon-studio';
const STORE = 'projects';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(db => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  }));
}

export function dbList(): Promise<Project[]> {
  return tx('readonly', s => s.getAll() as IDBRequest<Project[]>);
}

export function dbGet(id: string): Promise<Project | undefined> {
  return tx('readonly', s => s.get(id) as IDBRequest<Project | undefined>);
}

export function dbPut(p: Project): Promise<IDBValidKey> {
  p.updatedAt = Date.now();
  return tx('readwrite', s => s.put(p));
}

export function dbDelete(id: string): Promise<undefined> {
  return tx('readwrite', s => s.delete(id) as IDBRequest<undefined>);
}
