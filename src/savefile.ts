import { App, Notice, Platform, TFile, normalizePath } from "obsidian";

// Saving a big file (an exported book, an imported PDF) so that it really
// arrives whole.
//
// On Android, Obsidian's writeBinary hands the whole file to the system as
// one message, and the bytes can reach the disk seconds after the call has
// returned (a big one can also stall or crash the app). Checking the size
// right away saw 1 MB of 84 MB, and writing again then raced the first
// write. So on phones and tablets a big file is written in pieces to a
// hidden temporary file next to it, InkPages waits until all of it is on
// disk (the size stops growing at the full size), and only then gives it
// its real name: a half-written PDF never shows up in the vault.

const PIECE = 512 * 1024;
const BIG = 4 * 1024 * 1024;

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
  if (!Platform.isMobile || total <= BIG || !canAppend) {
    const file = await app.vault.createBinary(path, ab);
    const s = await settle(ad, path, total);
    return {
      size: s,
      file,
      why:
        s >= 0 && s !== total
          ? canAppend
            ? "the system stopped writing"
            : "this Obsidian can't save big files in pieces (update Obsidian to 1.12.3 or later)"
          : undefined,
    };
  }

  const slash = path.lastIndexOf("/");
  const dir = slash >= 0 ? path.slice(0, slash + 1) : "";
  const tmp = normalizePath(`${dir}.inkpages-saving-${Date.now().toString(36)}.tmp`);
  const note = new Notice(`Saving ${what}… 0 of ${mb(total)}`, 0);
  const show = (n: number, phase = "Saving") => note.setMessage(`${phase} ${what}… ${mb(n)} of ${mb(total)}`);
  try {
    await ad.writeBinary(tmp, ab.slice(0, PIECE));
    for (let o = PIECE; o < total; o += PIECE) {
      await ad.appendBinary!(tmp, ab.slice(o, Math.min(o + PIECE, total)));
      if ((o / PIECE) % 8 === 0) show(o);
    }
    // the last pieces may still be on their way to the disk
    const s = await settle(ad, tmp, total, (n) => show(n, "Finishing"));
    if (s >= 0 && s !== total) {
      await ad.remove(tmp).catch(() => {});
      return {
        size: s,
        file: null,
        why: s > total ? "the system wrote some pieces twice" : "the system stopped writing",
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
