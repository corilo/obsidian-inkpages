import { App, Notice, Platform, TFile, apiVersion, normalizePath } from "obsidian";

// Saving a PDF (an export, an imported book) so that it really arrives
// whole. On a BOOX tablet every PDF over 0.5–1 MB came out cut short:
// whatever is added to a file after its first write never gets there. So
// on phones and tablets the file is made with Obsidian's one write, read
// back from the disk, and — if it isn't whole — written again in place,
// whole and in one call, through Android's file plugin, then (last) as a
// text-only copy of the PDF. The way that worked goes first next time.

const PIECE = 512 * 1024;

export interface SaveResult {
  ok: boolean;
  size: number; // on disk (-1: can't tell)
  total: number; // what was meant (the text-only copy is bigger)
  file: TFile | null;
  why?: string; // when it didn't arrive whole
  way?: string;
}

type Adapter = App["vault"]["adapter"] & {
  appendBinary?: (p: string, d: ArrayBuffer) => Promise<void>;
};

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

async function sizeOf(ad: Adapter, path: string): Promise<number> {
  const st = await Promise.resolve(ad.stat?.(path)).catch(() => null);
  return st ? st.size : -1;
}

// Wait until the file is `total` bytes, or stops growing for `quietMs`.
async function settle(
  ad: Adapter,
  path: string,
  total: number,
  onSize?: (n: number) => void,
  quietMs = 6000,
  maxMs = 240000
): Promise<number> {
  if (typeof ad.stat !== "function") return -1; // can't tell
  const t0 = Date.now();
  let last = -2;
  let lastChange = Date.now();
  for (;;) {
    // not on the disk yet counts as empty: the first piece may still be coming
    const s = Math.max(0, await sizeOf(ad, path));
    if (s === total) return s;
    if (s !== last) {
      last = s;
      lastChange = Date.now();
      onSize?.(s);
    }
    if (s > total) return s;
    if (Date.now() - lastChange > quietMs || Date.now() - t0 > maxMs) return s;
    await wait(400);
  }
}

async function findFile(app: App, path: string): Promise<TFile | null> {
  // the vault's index can lag behind the disk on mobile
  for (let i = 0; i < 15; i++) {
    const f = app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) return f;
    await wait(200);
  }
  return null;
}

// Android's own file plugin (Capacitor, which Obsidian's mobile app is built
// on), for when Obsidian's appendBinary doesn't add anything (seen on BOOX).
type CapFs = {
  writeFile(o: { path: string; data: string; encoding?: string }): Promise<unknown>;
  appendFile(o: { path: string; data: string; encoding?: string }): Promise<unknown>;
  stat?(o: { path: string }): Promise<unknown>;
};
function capFs(): CapFs | null {
  const c = (window as unknown as { Capacitor?: { Plugins?: { Filesystem?: CapFs } } }).Capacitor;
  const f = c?.Plugins?.Filesystem;
  return f && typeof f.writeFile === "function" && typeof f.appendFile === "function" ? f : null;
}
// file:///storage/emulated/0/Documents/<vault>/<path>
export function fullUri(ad: Adapter, path: string): string | null {
  const a = ad as unknown as { getFullPath?: (p: string) => unknown; getFullRealPath?: (p: string) => unknown };
  for (const g of [a.getFullRealPath, a.getFullPath]) {
    try {
      const v = typeof g === "function" ? g.call(ad, path) : null;
      if (typeof v === "string" && v.startsWith("/")) return "file://" + v;
      if (typeof v === "string" && v.startsWith("file:")) return v;
    } catch (_) {
      /* next */
    }
  }
  try {
    const r = ad.getResourcePath(path);
    const m = /_capacitor_file_(\/[^?#]*)/.exec(r || "");
    if (m) return "file://" + decodeURIComponent(m[1]);
  } catch (_) {
    /* none */
  }
  return null;
}

async function capSize(ad: Adapter, path: string): Promise<number> {
  const fs = capFs();
  const uri = fs?.stat ? fullUri(ad, path) : null;
  if (!fs?.stat || !uri) return -1;
  try {
    const r = (await fs.stat({ path: uri })) as { size?: number };
    return typeof r?.size === "number" ? r.size : -1;
  } catch (_) {
    return -1;
  }
}

// What is really on the disk. First straight from the file (the web view
// serves vault files itself, without Obsidian in between), else through
// Obsidian; compared with what was meant (length and bytes).
async function readDisk(ad: Adapter, path: string): Promise<ArrayBuffer | null> {
  try {
    const url = ad.getResourcePath(path);
    if (url && !/^app:\/\//.test(url)) {
      const r = await fetch(url + (url.includes("?") ? "&" : "?") + "ip=" + Date.now(), { cache: "no-store" });
      if (r.ok) return await r.arrayBuffer();
    }
  } catch (_) {
    /* next */
  }
  try {
    return await ad.readBinary(path);
  } catch (_) {
    return null;
  }
}
async function check(ad: Adapter, path: string, want: Uint8Array): Promise<number> {
  const total = want.byteLength;
  const got = await readDisk(ad, path);
  if (!got) return Math.max(0, await sizeOf(ad, path));
  if (got.byteLength !== total) return got.byteLength;
  const b = new Uint8Array(got);
  for (let i = 0; i < total; i += 4096) if (want[i] !== b[i]) return -2;
  for (let i = Math.max(0, total - 256); i < total; i++) if (want[i] !== b[i]) return -2;
  return total;
}

// The file's size as the disk has it (the web view serves vault files
// itself), when it can be told without reading the whole file.
async function diskSize(ad: Adapter, path: string): Promise<number> {
  let url: string;
  try {
    url = ad.getResourcePath(path);
  } catch (_) {
    return -1;
  }
  if (!url || /^app:\/\//.test(url)) return -1;
  url += (url.includes("?") ? "&" : "?") + "ip=" + Date.now();
  try {
    const r = await fetch(url, { headers: { Range: "bytes=0-0" }, cache: "no-store" });
    const cr = /\/(\d+)\s*$/.exec(r.headers.get("Content-Range") || "");
    if (r.status === 206 && cr) return +cr[1];
    const cl = r.headers.get("Content-Length");
    if (r.status === 200 && cl) return +cl;
  } catch (_) {
    /* can't tell */
  }
  return -1;
}

// Wait until the whole file is on the disk: on Android the bytes can land
// after Obsidian says the write is done, and the size Obsidian reports can
// lag, so the size is also asked of the disk. Waits while it still grows
// (or hasn't started), then reads it back and compares.
async function waitWhole(ad: Adapter, path: string, want: Uint8Array, onSize?: (n: number) => void): Promise<number> {
  const total = want.byteLength;
  const quietMs = 10000 + Math.min(50000, (total / 1048576) * 500);
  const t0 = Date.now();
  let seen = -1;
  let changed = Date.now();
  for (;;) {
    const n = Math.max(await sizeOf(ad, path), await diskSize(ad, path), await capSize(ad, path), 0);
    if (n !== seen) {
      seen = n;
      changed = Date.now();
      onSize?.(n);
    }
    if (n >= total || Date.now() - changed > quietMs || Date.now() - t0 > 300000) break;
    await wait(1000);
  }
  return check(ad, path, want);
}

const latin1 = new TextDecoder("latin1");
const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<T>((_, rej) => window.setTimeout(() => rej(new Error("no answer")), ms))]);

// base64 without building a huge string by hand
function base64(d: Uint8Array): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => {
      const u = String(r.result || "");
      res(u.slice(u.indexOf(",") + 1));
    };
    r.onerror = () => rej(r.error || new Error("couldn't encode"));
    r.readAsDataURL(new Blob([d as unknown as BlobPart]));
  });
}

// The ways a file can be put on the disk from a plugin. The first three
// write the whole file in ONE call: on BOOX, anything added to a file after
// its first write (Obsidian's appendBinary, Android's appendFile — and
// Obsidian's own writeBinary past 1 MB) never arrives. The last two add
// pieces and are only in the save test, to show what the device does.
interface Way {
  id: string;
  label: string;
  text: boolean; // writes the text-only copy of the PDF
  test: boolean; // only in the save test
  can: (ad: Adapter) => boolean;
  run: (ad: Adapter, path: string, data: Uint8Array, show: (n: number) => void) => Promise<void>;
}
const ab = (u: Uint8Array, a: number, b: number) => u.slice(a, b).buffer;
export const WAYS: Way[] = [
  {
    id: "write",
    label: "Obsidian, one write",
    text: false,
    test: false,
    can: () => true,
    run: async (ad, path, d) => {
      await withTimeout(ad.writeBinary(path, ab(d, 0, d.length)), 180000);
    },
  },
  {
    id: "android",
    label: "Android, one write",
    text: false,
    test: false,
    can: (ad) => !!capFs() && !!fullUri(ad, "x"),
    run: async (ad, path, d) => {
      const data = await base64(d);
      await withTimeout(capFs()!.writeFile({ path: fullUri(ad, path)!, data }), 180000);
    },
  },
  {
    id: "text",
    label: "Obsidian, one text write",
    text: true,
    test: false,
    can: () => true,
    run: async (ad, path, d) => {
      await withTimeout(ad.write(path, latin1.decode(d)), 180000);
    },
  },
  {
    id: "pieces",
    label: "Obsidian, in pieces",
    text: false,
    test: true,
    can: (ad) => typeof ad.appendBinary === "function",
    run: async (ad, path, d, show) => {
      await ad.writeBinary(path, ab(d, 0, PIECE));
      for (let o = PIECE; o < d.length; o += PIECE) {
        await ad.appendBinary!(path, ab(d, o, Math.min(o + PIECE, d.length)));
        show(o);
      }
    },
  },
  {
    id: "android-pieces",
    label: "Android, in pieces",
    text: false,
    test: true,
    can: (ad) => !!capFs() && !!fullUri(ad, "x"),
    run: async (ad, path, d, show) => {
      const fs = capFs()!;
      const uri = fullUri(ad, path)!;
      await fs.writeFile({ path: uri, data: await base64(d.subarray(0, PIECE)) });
      for (let o = PIECE; o < d.length; o += PIECE) {
        await fs.appendFile({ path: uri, data: await base64(d.subarray(o, Math.min(o + PIECE, d.length))) });
        show(o);
      }
    },
  },
];

const WAY_KEY = "inkpages-save-way";

export async function writeBinaryChecked(
  app: App,
  path: string,
  buf: ArrayBuffer,
  what = "the PDF",
  asText?: () => Promise<Uint8Array | null>
): Promise<SaveResult> {
  const ad = app.vault.adapter as Adapter;
  const bin: Uint8Array = new Uint8Array(buf);
  const total = bin.length;

  // desktop: one write, as always
  if (!Platform.isMobile) {
    const file = await app.vault.createBinary(path, buf);
    const s = await settle(ad, path, total);
    return { ok: s < 0 || s === total, size: s, total, file, why: "the system stopped writing" };
  }

  // Phone / tablet. The file is made through Obsidian (so the vault knows
  // it), then, if it isn't whole on the disk, written again in place —
  // whole, in one call — another way. Nothing is ever deleted.
  const note = new Notice(`Saving ${what}…`, 0);
  const tried: string[] = [];
  let last = 0;
  try {
    let remembered = "";
    try {
      remembered = window.localStorage.getItem(WAY_KEY) || "";
    } catch (_) {
      /* none */
    }
    const order = WAYS.filter((w) => !w.test && w.can(ad));
    // a way that worked before goes first; Obsidian's write still makes the file
    order.sort((a, b) => +(b.id === remembered) - +(a.id === remembered));
    const knownOther = remembered && remembered !== "write" && order[0]?.id === remembered;

    let file: TFile | null = null;
    try {
      // when another way is known to be needed, the file is only made here
      file = await withTimeout(app.vault.createBinary(path, knownOther ? new ArrayBuffer(0) : buf), 180000);
    } catch (e) {
      if (!(await ad.exists(path))) throw e;
    }
    if (!knownOther) {
      const len = await waitWhole(ad, path, bin, (n) => note.setMessage(`Saving ${what}… ${mb(n)} of ${mb(total)}`));
      if (len === total) return done(app, path, file, total, "write");
      tried.push(`Obsidian ${len === -2 ? "wrote wrong bytes" : `stopped at ${mb(Math.max(0, len))}`}`);
      last = Math.max(0, len);
    }

    let text: Uint8Array | null | undefined;
    for (const w of order) {
      if (w.id === "write" && !knownOther) continue; // just tried
      let data = bin;
      if (w.text) {
        if (text === undefined) {
          note.setMessage(`Making a text-only copy of ${what}…`);
          text = asText ? await asText().catch(() => null) : null;
        }
        if (!text) continue;
        data = text;
      }
      note.setMessage(`Saving ${what} (${w.label})…`);
      try {
        await w.run(ad, path, data, () => {});
        const len = await waitWhole(ad, path, data, (n) =>
          note.setMessage(`Saving ${what} (${w.label})… ${mb(n)} of ${mb(data.length)}`)
        );
        if (len === data.length) return done(app, path, file, data.length, w.id, w.label);
        tried.push(`${w.label}: ${len === -2 ? "wrong bytes" : mb(Math.max(0, len))}`);
        last = Math.max(last, len);
      } catch (e) {
        tried.push(`${w.label}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return { ok: false, size: last, total, file: file ?? (await findFile(app, path)), why: tried.join("; ") };
  } finally {
    note.hide();
  }
}

async function done(app: App, path: string, file: TFile | null, size: number, id: string, label?: string): Promise<SaveResult> {
  try {
    window.localStorage.setItem(WAY_KEY, id);
  } catch (_) {
    /* fine */
  }
  return { ok: true, size, total: size, file: file ?? (await findFile(app, path)), way: label ?? "one write" };
}

// Command "Test saving PDFs on this device": each way with a 3 MB file, kept in
// "InkPages save test/" so the sizes can also be checked in a file manager.
export async function saveTest(app: App): Promise<string[]> {
  const ad = app.vault.adapter as Adapter;
  const folder = "InkPages save test";
  if (!(await ad.exists(folder))) await ad.mkdir(folder);
  const n = 3 * 1048576;
  const bin = new Uint8Array(n);
  for (let i = 0; i < n; i++) bin[i] = (i * 7919 + (i >> 9)) & 255;
  const txt = new Uint8Array(n);
  for (let i = 0; i < n; i++) txt[i] = 33 + ((i * 31 + (i >> 11)) % 90);
  const out: string[] = [`Obsidian ${apiVersion}, ${Platform.isAndroidApp ? "Android" : Platform.isMobile ? "mobile" : "desktop"}`];
  for (const w of WAYS) {
    const p = `${folder}/${w.id}.${w.text ? "txt" : "bin"}`;
    if (!w.can(ad)) {
      out.push(`${w.label}: not available`);
      continue;
    }
    const data = w.text ? txt : bin;
    try {
      await ad.remove(p).catch(() => {});
      await w.run(ad, p, data, () => {});
      const len = await waitWhole(ad, p, data);
      const st = await sizeOf(ad, p);
      out.push(`${w.label}: ${len === n ? "OK" : len === -2 ? "wrong bytes" : mb(Math.max(0, len))} (Obsidian says ${mb(Math.max(0, st))}) → ${p}`);
    } catch (e) {
      out.push(`${w.label}: failed — ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

// "84.1 MB", "12 KB"
export const mb = (n: number) =>
  n >= 104858 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(n > 0 ? 1 : 0, Math.round(n / 1024))} KB`;
