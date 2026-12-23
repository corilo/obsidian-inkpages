import { deviceGet, deviceSet } from "./internals";
import { LocalReply, localRequest } from "./localhttp";
import { App, Notice, Platform, TFile, apiVersion } from "obsidian";
import { plain } from "./util";

// Saving a PDF (an export, an imported book) so that it really arrives
// whole. On a BOOX tablet every PDF over 0.5–1 MB came out cut short:
// whatever is added to a file in the vault after its first write never gets
// there. So on phones and tablets the file is made with Obsidian's one
// write and read back from the disk; if it isn't whole it is written again
// in place: in one call through Android's file plugin (small files), or put
// together in Obsidian's own app storage and copied into the vault by
// Android (any size). The way that worked goes first next time.

const PIECE = 512 * 1024;

export interface SaveResult {
  ok: boolean;
  size: number; // on disk (-1: can't tell)
  total: number; // what was meant (the text-only copy is bigger)
  file: TFile | null;
  why?: string; // when it didn't arrive whole
  way?: string;
}

type Adapter = App["vault"]["adapter"];
// adding to a file (Obsidian 1.12.3+): only for the save test
interface CanAppend {
  appendBinary?(p: string, d: ArrayBuffer): Promise<void>;
}
const canAppend = (ad: Adapter) => ad as unknown as CanAppend;

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

async function sizeOf(ad: Adapter, path: string): Promise<number> {
  const st = await ad.stat(path).catch((): null => null);
  return st ? st.size : -1;
}

// Wait until the file is `total` bytes, or stops growing for `quietMs`.
export async function settle(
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
type CapOpts = { path: string; data: string; encoding?: string; directory?: string };
type CapFs = {
  writeFile(o: CapOpts): Promise<unknown>;
  appendFile(o: CapOpts): Promise<unknown>;
  stat?(o: { path: string; directory?: string }): Promise<unknown>;
  getUri?(o: { path: string; directory: string }): Promise<{ uri: string }>;
  copy?(o: { from: string; to: string }): Promise<unknown>;
  deleteFile?(o: { path: string; directory?: string }): Promise<unknown>;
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
      const v: unknown = typeof g === "function" ? g.call(ad, path) : null;
      if (typeof v === "string" && v.startsWith("/")) return "file://" + v;
      if (typeof v === "string" && v.startsWith("file:")) return v;
    } catch {
      /* next */
    }
  }
  try {
    const r = ad.getResourcePath(path);
    const m = /_capacitor_file_(\/[^?#]*)/.exec(r || "");
    if (m) return "file://" + decodeURIComponent(m[1]);
  } catch {
    /* none */
  }
  return null;
}

async function capSize(ad: Adapter, path: string): Promise<number> {
  const capFiles = capFs();
  const uri = capFiles?.stat ? fullUri(ad, path) : null;
  if (!capFiles?.stat || !uri) return -1;
  try {
    const r = (await capFiles.stat({ path: uri })) as { size?: number };
    return typeof r?.size === "number" ? r.size : -1;
  } catch {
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
      const r = await localRequest(url + (url.includes("?") ? "&" : "?") + "ip=" + Date.now());
      if (r.status === 200) return r.data;
    }
  } catch {
    /* next */
  }
  try {
    return await ad.readBinary(path);
  } catch {
    return null;
  }
}
async function check(ad: Adapter, path: string, want: Uint8Array): Promise<number> {
  const total = want.byteLength;
  // a big file: compare samples read straight from the disk (a whole second
  // copy of a big book in memory is too much for a tablet)
  if (total > 8 * 1048576) {
    const r = await sampled(ad, path, want);
    if (r !== null) return r;
  }
  const got = await readDisk(ad, path);
  if (!got) return Math.max(0, await sizeOf(ad, path));
  if (got.byteLength !== total) return got.byteLength;
  const b = new Uint8Array(got);
  for (let i = 0; i < total; i += 4096) if (want[i] !== b[i]) return -2;
  for (let i = Math.max(0, total - 256); i < total; i++) if (want[i] !== b[i]) return -2;
  return total;
}

// 24 pieces of 64 KB spread over the file, and its end, through the web
// view's own file server; null when it doesn't serve pieces.
async function sampled(ad: Adapter, path: string, want: Uint8Array): Promise<number | null> {
  let url: string;
  try {
    url = ad.getResourcePath(path);
  } catch {
    return null;
  }
  if (!url || /^app:\/\//.test(url)) return null;
  url += (url.includes("?") ? "&" : "?") + "ip=" + Date.now();
  const total = want.byteLength;
  const W = 65536;
  const at: number[] = [];
  for (let i = 0; i < 24; i++) at.push(Math.floor(((total - W) * i) / 23));
  for (const a of at) {
    let r: LocalReply;
    try {
      r = await localRequest(url, { range: `bytes=${a}-${a + W - 1}`, only: 206 });
    } catch {
      return null;
    }
    const cr = /bytes (\d+)-(\d+)\/(\d+)/.exec(r.range);
    if (r.status !== 206 || !cr || +cr[1] !== a) {
      return null;
    }
    if (+cr[3] !== total) {
      return +cr[3];
    }
    const b = new Uint8Array(r.data);
    if (b.length !== W) return null;
    for (let i = 0; i < W; i++) if (b[i] !== want[a + i]) return -2;
  }
  return total;
}

// The file's size as the disk has it (the web view serves vault files
// itself), when it can be told without reading the whole file.
async function diskSize(ad: Adapter, path: string): Promise<number> {
  let url: string;
  try {
    url = ad.getResourcePath(path);
  } catch {
    return -1;
  }
  if (!url || /^app:\/\//.test(url)) return -1;
  url += (url.includes("?") ? "&" : "?") + "ip=" + Date.now();
  try {
    const r = await localRequest(url, { range: "bytes=0-0", only: 206 });
    const cr = /\/(\d+)\s*$/.exec(r.range);
    if (r.status === 206 && cr) return +cr[1];
    if (r.status === 200 && r.length >= 0) return r.length;
  } catch {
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
      const u = typeof r.result === "string" ? r.result : "";
      res(u.slice(u.indexOf(",") + 1));
    };
    r.onerror = () => rej(r.error || new Error("couldn't encode"));
    r.readAsDataURL(new Blob([d as unknown as BlobPart]));
  });
}

// The ways a file can be put on the disk from a plugin. On BOOX, whatever
// is added to a file in the vault after its first write never arrives
// (Obsidian's appendBinary, Android's appendFile — and Obsidian's own
// writeBinary past 1 MB), so no way here adds to a vault file:
// - one write of the whole file (Obsidian, Android, or a text-only copy of
//   the PDF): only up to ONE_CALL bytes — handing Android a whole big book
//   at once ran Obsidian out of memory and closed it;
// - any size: the file is put together in Obsidian's own app storage (not
//   the vault), then Android copies it into the vault in one go.
// The last two (pieces into the vault) are only in the save test.
const ONE_CALL = 12 * 1048576;
const CHUNK = 2 * 1048576;
interface Way {
  id: string;
  label: string;
  text: boolean; // writes the text-only copy of the PDF
  test: boolean; // only in the save test
  max: number; // biggest file it may be given
  can: (ad: Adapter) => boolean;
  run: (ad: Adapter, path: string, data: Uint8Array, show: (n: number) => void) => Promise<void>;
}
const ab = (u: Uint8Array, a: number, b: number) => u.slice(a, b).buffer;
const capOk = (ad: Adapter) => !!capFs() && !!fullUri(ad, "x");
export const WAYS: Way[] = [
  {
    id: "write",
    label: "Obsidian, one write",
    text: false,
    test: false,
    max: Infinity,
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
    max: ONE_CALL,
    can: capOk,
    run: async (ad, path, d) => {
      const data = await base64(d);
      await withTimeout(capFs().writeFile({ path: fullUri(ad, path), data }), 180000);
    },
  },
  {
    id: "android-copy",
    label: "Android, copied from the app's storage",
    text: false,
    test: false,
    max: Infinity,
    can: (ad) => {
      const f = capFs();
      return capOk(ad) && !!f && typeof f.getUri === "function" && typeof f.copy === "function" && typeof f.stat === "function";
    },
    run: async (ad, path, d, show) => {
      const capFiles = capFs();
      const name = `inkpages-saving-${Date.now().toString(36)}.bin`;
      const at = { path: name, directory: "CACHE" };
      try {
        await withTimeout(capFiles.writeFile({ ...at, data: await base64(d.subarray(0, CHUNK)) }), 120000);
        for (let o = CHUNK; o < d.length; o += CHUNK) {
          show(o);
          await withTimeout(capFiles.appendFile({ ...at, data: await base64(d.subarray(o, Math.min(o + CHUNK, d.length))) }), 120000);
        }
        show(d.length);
        const st = (await capFiles.stat(at)) as { size?: number };
        if (st?.size !== d.length) throw new Error(`the app's storage kept ${mb(st?.size ?? 0)}`);
        const { uri } = await capFiles.getUri(at);
        const to = fullUri(ad, path);
        try {
          await withTimeout(capFiles.copy({ from: uri, to }), 180000);
        } catch (e) {
          // (some versions won't copy over a file: this one is our own, new)
          if (!capFiles.deleteFile) throw e;
          await capFiles.deleteFile({ path: to }).catch(() => {});
          await withTimeout(capFiles.copy({ from: uri, to }), 180000);
        }
      } finally {
        await capFiles.deleteFile?.(at).catch(() => {});
      }
    },
  },
  {
    id: "text",
    label: "Obsidian, one text write",
    text: true,
    test: false,
    max: ONE_CALL,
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
    max: Infinity,
    can: (ad) => typeof canAppend(ad).appendBinary === "function",
    run: async (ad, path, d, show) => {
      // appendBinary is new in Obsidian 1.12.3 (can() checked it is there)
      const to = canAppend(ad);
      if (!to.appendBinary) throw new Error("this Obsidian can't append to a file");
      await ad.writeBinary(path, ab(d, 0, PIECE));
      for (let o = PIECE; o < d.length; o += PIECE) {
        await to.appendBinary(path, ab(d, o, Math.min(o + PIECE, d.length)));
        show(o);
      }
    },
  },
  {
    id: "android-pieces",
    label: "Android, in pieces",
    text: false,
    test: true,
    max: Infinity,
    can: capOk,
    run: async (ad, path, d, show) => {
      const capFiles = capFs();
      const uri = fullUri(ad, path);
      await capFiles.writeFile({ path: uri, data: await base64(d.subarray(0, PIECE)) });
      for (let o = PIECE; o < d.length; o += PIECE) {
        await capFiles.appendFile({ path: uri, data: await base64(d.subarray(o, Math.min(o + PIECE, d.length))) });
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
  const ad = app.vault.adapter;
  const bin: Uint8Array = new Uint8Array(buf);
  const total = bin.length;

  // desktop: one write, as always
  if (!Platform.isMobile) {
    const file = await app.vault.createBinary(path, buf);
    const s = await settle(ad, path, total);
    return { ok: s < 0 || s === total, size: s, total, file, why: "the system stopped writing" };
  }

  // Phone / tablet. The file is made through Obsidian (so the vault knows
  // it), then, if it isn't whole on the disk, written again in the same
  // place another way (see WAYS). Every way is read back from the disk.
  const note = new Notice(`Saving ${what}…`, 0);
  const tried: string[] = [];
  let last = 0;
  try {
    const remembered = plain(deviceGet(app, WAY_KEY)); // (each device has its own)
    // never hand a way more than it can take (a too-big single write closed Obsidian)
    const order = WAYS.filter((w) => !w.test && w.can(ad) && total <= w.max);
    // a way that worked before goes first; when that wasn't Obsidian's own
    // write, Obsidian only makes the (empty) file, and its write comes last
    const knownOther = !!remembered && remembered !== "write";
    order.sort((a, b) => +(b.id === remembered) - +(a.id === remembered));
    if (knownOther) order.push(...order.splice(order.findIndex((w) => w.id === "write"), 1));

    let file: TFile | null = null;
    try {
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
        if (total > w.max) continue;
        if (text === undefined) {
          note.setMessage(`Making a text-only copy of ${what}…`);
          text = asText ? await asText().catch((): null => null) : null;
        }
        if (!text) continue;
        data = text;
      }
      note.setMessage(`Saving ${what} (${w.label})…`);
      try {
        await w.run(ad, path, data, (n) => note.setMessage(`Saving ${what} (${w.label})… ${mb(n)} of ${mb(data.length)}`));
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
  deviceSet(app, WAY_KEY, id);
  return { ok: true, size, total: size, file: file ?? (await findFile(app, path)), way: label ?? "one write" };
}

// Command "Test saving PDFs on this device": each way with a 3 MB file, kept in
// "InkPages save test/" so the sizes can also be checked in a file manager.
export async function saveTest(app: App): Promise<string[]> {
  const ad = app.vault.adapter;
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
