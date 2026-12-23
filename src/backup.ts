import { App, normalizePath } from "obsidian";

// Backup copies of notebooks (S5), in the plugin's own folder
// (.obsidian/plugins/inkpages/backups), out of the vault's way:
//  - "opened": the file as it was on disk when you opened it, written once
//    per session just before InkPages first saves over it;
//  - "recent": what was being saved, at most every 10 minutes;
//  - "damaged": a file that couldn't be read, kept before it is replaced.
// One of each per notebook, for the most recent notebooks only.

export type Slot = "opened" | "recent" | "damaged";
export interface BackupEntry {
  path: string; // the notebook
  at: Partial<Record<Slot, number>>; // when each copy was made
  size: Partial<Record<Slot, number>>;
  pages: Partial<Record<Slot, number>>;
  key: string;
}

const KEEP_NOTEBOOKS = 12;
export const RECENT_EVERY_MS = 10 * 60 * 1000;

// a short, stable name for a path
function keyOf(path: string): string {
  let h1 = 0x811c9dc5,
    h2 = 0x1234567;
  for (let i = 0; i < path.length; i++) {
    const c = path.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822519);
  }
  const slug = (path.split("/").pop() || "notebook")
    .replace(/\.ink$/, "")
    .replace(/[^\w\- ]+/g, "")
    .trim()
    .slice(0, 40);
  return `${slug || "notebook"}-${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

export class Backups {
  private index: Record<string, BackupEntry> | null = null;
  private busy: Promise<unknown> = Promise.resolve();
  constructor(private app: App, private pluginDir: string) {}
  get dir() {
    return normalizePath(`${this.pluginDir}/backups`);
  }
  private get indexPath() {
    return `${this.dir}/index.json`;
  }
  private async load(): Promise<Record<string, BackupEntry>> {
    if (this.index) return this.index;
    const ad = this.app.vault.adapter;
    try {
      if (await ad.exists(this.indexPath)) this.index = JSON.parse(await ad.read(this.indexPath)) as Record<string, BackupEntry>;
    } catch (e) {
      console.warn("InkPages: backup list unreadable, starting a new one", e);
    }
    if (!this.index || typeof this.index !== "object") this.index = {};
    return this.index;
  }
  private file(e: BackupEntry, slot: Slot) {
    return `${this.dir}/${e.key}.${slot}.ink`;
  }
  // one at a time: they share the index file
  private queue<T>(f: () => Promise<T>): Promise<T> {
    const r = this.busy.then(f, f);
    this.busy = r.catch(() => undefined);
    return r;
  }
  async entry(path: string): Promise<BackupEntry | null> {
    return (await this.load())[path] ?? null;
  }
  write(path: string, slot: Slot, text: string, pages: number): Promise<boolean> {
    return this.queue(async () => {
      try {
        const ad = this.app.vault.adapter;
        const idx = await this.load();
        if (!(await ad.exists(this.dir))) await ad.mkdir(this.dir);
        const e = idx[path] ?? (idx[path] = { path, at: {}, size: {}, pages: {}, key: keyOf(path) });
        await ad.write(this.file(e, slot), text);
        e.at[slot] = Date.now();
        e.size[slot] = text.length;
        e.pages[slot] = pages;
        await this.prune(idx, path);
        await ad.write(this.indexPath, JSON.stringify(idx));
        return true;
      } catch (err) {
        console.error("InkPages: could not write a backup of", path, err);
        return false;
      }
    });
  }
  async read(path: string, slot: Slot): Promise<string | null> {
    const e = await this.entry(path);
    if (!e || !e.at[slot]) return null;
    try {
      return await this.app.vault.adapter.read(this.file(e, slot));
    } catch {
      return null;
    }
  }
  // the newest copy that has pages
  async best(path: string): Promise<{ slot: Slot; at: number; pages: number } | null> {
    const e = await this.entry(path);
    if (!e) return null;
    let out: { slot: Slot; at: number; pages: number } | null = null;
    for (const slot of ["recent", "opened"] as Slot[]) {
      const at = e.at[slot],
        pages = e.pages[slot] ?? 0;
      if (at && pages > 0 && (!out || at > out.at)) out = { slot, at, pages };
    }
    return out;
  }
  // a notebook was renamed or moved: its copies go with it
  moved(oldPath: string, newPath: string) {
    return this.queue(async () => {
      const idx = await this.load();
      const e = idx[oldPath];
      if (!e) return;
      delete idx[oldPath];
      e.path = newPath;
      idx[newPath] = e;
      await this.app.vault.adapter.write(this.indexPath, JSON.stringify(idx)).catch(() => undefined);
    });
  }
  // the one just written always stays
  private async prune(idx: Record<string, BackupEntry>, keep: string) {
    const last = (e: BackupEntry) => Math.max(0, ...Object.values(e.at).map((n) => n ?? 0));
    const all = Object.values(idx)
      .filter((e) => e.path !== keep)
      .sort((a, b) => last(b) - last(a));
    for (const e of all.slice(KEEP_NOTEBOOKS - 1)) {
      for (const slot of Object.keys(e.at) as Slot[])
        await this.app.vault.adapter.remove(this.file(e, slot)).catch(() => undefined);
      delete idx[e.path];
    }
  }
}
