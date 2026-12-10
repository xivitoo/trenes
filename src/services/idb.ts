import type { RenfeStaticDataset } from '../types/rail';

const DB_NAME = 'trenes-xiviot-db';
const DB_VERSION = 1;
const STORE_NAME = 'static_catalog';
const DATASET_KEY = 'renfe_static_v1';

interface StoredCatalogRecord {
  key: string;
  version: string;
  cachedAt: number;
  dataset: RenfeStaticDataset;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function readStaticCatalogFromIDB(): Promise<RenfeStaticDataset | null> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(DATASET_KEY);

      req.onsuccess = () => {
        const record = req.result as StoredCatalogRecord | undefined;
        resolve(record?.dataset ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('IDB read failed'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function writeStaticCatalogToIDB(dataset: RenfeStaticDataset): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: StoredCatalogRecord = {
        key: DATASET_KEY,
        version: dataset.version,
        cachedAt: Date.now(),
        dataset,
      };
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('IDB write failed'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    // Graceful fallback when storage quota is unavailable
  }
}

export async function loadStaticCatalog(): Promise<RenfeStaticDataset> {
  const cached = await readStaticCatalogFromIDB();

  try {
    const response = await fetch(`${import.meta.env.BASE_URL}data/renfe-static.json`, {
      cache: cached ? 'no-cache' : 'default',
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const fresh = (await response.json()) as RenfeStaticDataset;
    if (!cached || cached.version !== fresh.version) {
      await writeStaticCatalogToIDB(fresh);
    }
    return fresh;
  } catch (err) {
    if (cached) {
      return cached;
    }
    throw err;
  }
}
