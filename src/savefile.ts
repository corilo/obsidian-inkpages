import { App, Notice, Platform, TFile, normalizePath } from "obsidian";

// Saving a big file (an exported book, an imported PDF) so that it really
// arrives whole.
//
// On Android, Obsidian's writeBinary hands the whole file to the system as
// one message, and the bytes can reach the disk seconds after the call has
// returned (a big one can also stall or crash the app). Checking the size
// right away saw 1 MB of 84 MB, and writing again then raced the first
// write. So on phones and tablets a big file is written in pieces to a
// hidden temporary file next to it, InkPages reads it back to make sure all
// of it is on disk, and only then gives it its real name: a half-written PDF
// never shows up in the vault. On BOOX, Obsidian's appendBinary returned
// but added nothing; then the pieces go through Android's file plugin.

const PIECE = 512 * 1024;

export interface SaveResult {
  size: number; // on disk (-1: can't tell)
  file: TFile | null;
  why?: string; // when it didn't arrive whole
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
  writeFile(o: { path: string; data: string }): Promise<unknown>;
  appendFile(o: { path: string; data: string }): Promise<unknown>;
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
function b64(ab: ArrayBuffer): string {
  const u = new Uint8Array(ab);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000)));
  return btoa(s);
}

// What is really on the disk: the size Obsidian reports can lag (or be
// stale), so read the file back and compare it with what was meant.
async function check(ad: Adapter, path: string, ab: ArrayBuffer, onSize?: (n: number) => void): Promise<number> {
  const total = ab.byteLength;
  await settle(ad, path, total, onSize, 4000, 120000);
  let got: ArrayBuffer;
  try {
    got = await ad.readBinary(path);
  } catch (_) {
    return Math.max(0, await sizeOf(ad, path));
  }
  if (got.byteLength !== total) return got.byteLength;
  // same length: spot-check the bytes (one per 64 KB, and the end)
  const a = new Uint8Array(ab),
    b = new Uint8Array(got);
  for (let i = 0; i < total; i += 65536) if (a[i] !== b[i]) return -2;
  for (let i = Math.max(0, total - 256); i < total; i++) if (a[i] !== b[i]) return -2;
  return total;
}

export async function writeBinaryChecked(
  app: App,
  path: string,
  ab: ArrayBuffer,
  what = "the PDF"
): Promise<SaveResult> {
  const ad = app.vault.adapter as Adapter;
  const total = ab.byteLength;
  const canAppend = typeof ad.appendBinary === "function";

  // desktop, or a small file: one write, then make sure it's all there
  if (!Platform.isMobile || total <= PIECE) {
    const file = await app.vault.createBinary(path, ab);
    const s = await settle(ad, path, total);
    return { size: s, file, why: s >= 0 && s !== total ? "the system stopped writing" : undefined };
  }

  const slash = path.lastIndexOf("/");
  const dir = slash >= 0 ? path.slice(0, slash + 1) : "";
  const tmp = normalizePath(`${dir}.inkpages-saving-${Date.now().toString(36)}.tmp`);
  const note = new Notice(`Saving ${what}…`, 0);
  const show = (n: number, phase: string) => note.setMessage(`${phase} ${what}… ${mb(n)} of ${mb(total)}`);
  const tried: string[] = [];
  const said = (n: number) => (n === -2 ? "wrong bytes" : mb(n));
  let len = -1;
  try {
    // 1. Obsidian: the first piece, then add the others
    if (canAppend) {
      await ad.writeBinary(tmp, ab.slice(0, PIECE));
      for (let o = PIECE; o < total; o += PIECE) {
        await ad.appendBinary!(tmp, ab.slice(o, Math.min(o + PIECE, total)));
        if ((o / PIECE) % 8 === 0) show(o, "Saving");
      }
      len = await check(ad, tmp, ab, (n) => show(n, "Checking"));
      tried.push(`Obsidian ${said(len)}`);
    }
    // 2. Android's file plugin, piece by piece
    if (len !== total) {
      const fs = capFs();
      const uri = fullUri(ad, tmp);
      if (!fs || !uri) tried.push(`Android ${fs ? "no path" : "not available"}`);
      else {
        try {
          await fs.writeFile({ path: uri, data: b64(ab.slice(0, PIECE)) });
          for (let o = PIECE; o < total; o += PIECE) {
            await fs.appendFile({ path: uri, data: b64(ab.slice(o, Math.min(o + PIECE, total))) });
            if ((o / PIECE) % 8 === 0) show(o, "Saving (another way)");
          }
          len = await check(ad, tmp, ab, (n) => show(n, "Checking"));
          tried.push(`Android ${said(len)}`);
        } catch (e) {
          tried.push(`Android failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 120));
        }
      }
    }
    // 3. an old Obsidian with nothing else: one big write
    if (len !== total && !canAppend) {
      await ad.writeBinary(tmp, ab);
      len = await check(ad, tmp, ab, (n) => show(n, "Checking"));
      tried.push(`one write ${said(len)}`);
    }
    if (len !== total) {
      await ad.remove(tmp).catch(() => {});
      return {
        size: Math.max(0, len),
        file: null,
        why:
          tried.join("; ") +
          (canAppend ? "" : " — updating Obsidian (1.12.3 or later) may help"),
      };
    }
    if (await ad.exists(path)) await ad.remove(path);
    await ad.rename(tmp, path);
    return { size: total, file: await findFile(app, path) };
  } catch (e) {
    await ad.remove(tmp).catch(() => {});
    throw e;
  } finally {
    note.hide();
  }
}

// "84.1 MB", "12 KB"
export const mb = (n: number) =>
  n >= 104858 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(n > 0 ? 1 : 0, Math.round(n / 1024))} KB`;
