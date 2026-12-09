// Page thumbnails kept between sessions (roadmap P4).
//
// Stored in this device's IndexedDB, not in the vault: no extra files for
// Obsidian Sync to carry, and each device keeps thumbnails at its own size.
// An entry is used only if the page still has the same content signature, so
// a page edited on another device is simply drawn again.

const DB = "inkpages-thumbs";
const STORE = "thumbs";
const MAX_ENTRIES = 4000; // a few thousand small JPEGs: a few tens of MB at most

export interface StoredThumb {
  sig: string;
  w: number;
  blob: Blob;
  at: number; // last used (ms)
}

let dbP: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (dbP) return dbP;
  dbP = new Promise((res) => {
    try {
      if (typeof indexedDB === "undefined") return res(null);
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => {
        const d = rq.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE).createIndex("at", "at");
      };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
      rq.onblocked = () => res(null);
    } catch (_) {
      res(null);
    }
  });
  return dbP;
}

function req<T>(r: IDBRequest<T>): Promise<T | null> {
  return new Promise((res) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => res(null);
  });
}

export async function getThumb(key: string): Promise<StoredThumb | null> {
  const d = await db();
  if (!d) return null;
  try {
    const v = (await req(d.transaction(STORE, "readonly").objectStore(STORE).get(key))) as StoredThumb | null;
    return v && v.blob ? v : null;
  } catch (_) {
    return null;
  }
}

export async function putThumb(key: string, t: StoredThumb): Promise<void> {
  const d = await db();
  if (!d) return;
  try {
    await req(d.transaction(STORE, "readwrite").objectStore(STORE).put(t, key));
  } catch (_) {
    /* storage full or unavailable: thumbnails are only a cache */
  }
}

// Drop the least recently used entries beyond the cap.
export async function pruneThumbs(max = MAX_ENTRIES): Promise<number> {
  const d = await db();
  if (!d) return 0;
  try {
    const st = d.transaction(STORE, "readwrite").objectStore(STORE);
    const n = (await req(st.count())) ?? 0;
    if (n <= max) return 0;
    let drop = n - max;
    let dropped = 0;
    await new Promise<void>((res) => {
      const cur = st.index("at").openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c || drop <= 0) return res();
        c.delete();
        drop--;
        dropped++;
        c.continue();
      };
      cur.onerror = () => res();
    });
    return dropped;
  } catch (_) {
    return 0;
  }
}

// A short, stable fingerprint of a string (FNV-1a, two lanes).
export function fingerprint(s: string): string {
  let a = 0x811c9dc5,
    b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36) + "." + s.length.toString(36);
}
