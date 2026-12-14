import { ApiError, completeRecording, putPart } from "./lesson-api";

/**
 * Audio is written to IndexedDB before it is sent, and removed only after the
 * server has it. A dropped connection, a reload or a crashed tab loses nothing
 * that was already captured.
 */
export type OutboxEntry = {
  recordingId: string;
  bookingId: string;
  partCount: number;
  markers: number[];
  seconds: number;
  updatedAt: number;
};

const DB = "tutorconnect-recordings";

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("entries", { keyPath: "recordingId" });
      request.result.createObjectStore("parts");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(store: "entries" | "parts", mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = action(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result as T);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

const key = (recordingId: string, index: number) => [recordingId, index];
const range = (recordingId: string) => IDBKeyRange.bound([recordingId, 0], [recordingId, Number.MAX_SAFE_INTEGER]);

export const saveEntry = (entry: OutboxEntry) =>
  run("entries", "readwrite", (s) => s.put({ ...entry, updatedAt: Date.now() }));
export const savePart = (recordingId: string, index: number, data: Blob) =>
  run("parts", "readwrite", (s) => s.put(data, key(recordingId, index)));
export const listEntries = async (bookingId: string) =>
  (await run<OutboxEntry[]>("entries", "readonly", (s) => s.getAll())).filter((e) => e.bookingId === bookingId);

export async function discardEntry(recordingId: string) {
  await run("parts", "readwrite", (s) => s.delete(range(recordingId)));
  await run("entries", "readwrite", (s) => s.delete(recordingId));
}

/** Sends every part still held locally, oldest first. Throws when offline. */
export async function sendPending(recordingId: string) {
  const keys = await run<Array<[string, number]>>("parts", "readonly", (s) => s.getAllKeys(range(recordingId)));
  for (const [, index] of keys) {
    const data = await run<Blob | undefined>("parts", "readonly", (s) => s.get(key(recordingId, index)));
    if (!data) continue;
    await putPart(recordingId, index, data);
    await run("parts", "readwrite", (s) => s.delete(key(recordingId, index)));
  }
}

export async function finishEntry(entry: OutboxEntry) {
  await sendPending(entry.recordingId);
  await completeRecording(entry.recordingId, entry.partCount, entry.markers);
  await discardEntry(entry.recordingId);
}

/** Worth trying again: no network, a server hiccup, or too many requests. */
export const isTransient = (error: unknown) =>
  error instanceof ApiError && (error.status === 0 || error.status === 429 || (error.status >= 500 && error.status !== 507));
