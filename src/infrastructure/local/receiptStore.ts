const DB_NAME = 'workdesk_gastos_demo_media_v1';
const DB_VERSION = 1;
const STORE_NAME = 'receipts';

function openMediaDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Error abriendo IndexedDB.'));
  });
}

export async function saveLocalReceiptImage(id: string, dataUrl: string): Promise<string> {
  const db = await openMediaDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put({ id, dataUrl, savedAt: new Date().toISOString() });
    req.onsuccess = () => resolve(`idb:${id}`);
    req.onerror = () => reject(req.error ?? new Error('Error guardando foto local.'));
    tx.oncomplete = () => db.close();
  });
}

export async function getLocalReceiptImage(receiptPath: string): Promise<string | null> {
  if (!receiptPath) return null;
  if (receiptPath.startsWith('data:') || receiptPath.startsWith('http')) {
    return receiptPath;
  }
  const id = receiptPath.replace(/^idb:/, '');
  const db = await openMediaDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => {
      const rec = req.result as { dataUrl?: string } | undefined;
      resolve(rec?.dataUrl ?? null);
    };
    req.onerror = () => reject(req.error ?? new Error('Error leyendo foto local.'));
    tx.oncomplete = () => db.close();
  });
}
