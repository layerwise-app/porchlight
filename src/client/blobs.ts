/** Photos that wait to be sent, kept in the browser so a reload loses nothing. */

const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('porchlight', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function use<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T>((resolve, reject) => {
      const request = work(db.transaction('photos', mode).objectStore('photos'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch {
    // Private windows may have no storage. The photo then lasts for this visit.
    return undefined;
  }
}

const memory = new Map<string, Blob>();

export const blobs = {
  async put(id: string, blob: Blob) {
    memory.set(id, blob);
    await use('readwrite', (s) => s.put(blob, id));
  },
  get: async (id: string) =>
    memory.get(id) ?? (await use<Blob>('readonly', (s) => s.get(id) as IDBRequest<Blob>)),
  async drop(id: string) {
    memory.delete(id);
    await use('readwrite', (s) => s.delete(id));
  }
};
