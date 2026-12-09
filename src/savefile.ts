import { App, Notice, TFile } from "obsidian";

// Save a (possibly very big) new file and check it all got there. On BOOX /
// Android, Obsidian hands a file to the system in one go, and a big one (a
// whole book) can stop after the first MB, leaving a PDF nothing can open:
// then it's written again in pieces of 512 KB. `size` is what is on disk
// (-1 if that can't be told); `file` is the vault's file, if it gave one.
export async function writeBinaryChecked(
  app: App,
  path: string,
  ab: ArrayBuffer,
  what = "the PDF"
): Promise<{ size: number; file: TFile | null }> {
  const ad = app.vault.adapter;
  const size = async () => {
    const st = await Promise.resolve(ad.stat?.(path)).catch(() => null);
    return st ? st.size : -1;
  };
  let err: unknown = null;
  let file: TFile | null = null;
  try {
    file = await app.vault.createBinary(path, ab);
  } catch (e) {
    err = e;
  }
  let s = await size();
  // the system may still be finishing the write
  for (let i = 0; i < 4 && s >= 0 && s < ab.byteLength; i++) {
    await new Promise((r) => window.setTimeout(r, 500));
    s = await size();
  }
  if (s === ab.byteLength || (s < 0 && !err)) return { size: s, file };
  const append = (ad as { appendBinary?: (p: string, d: ArrayBuffer) => Promise<void> }).appendBinary;
  if (typeof append !== "function") {
    if (err) throw err;
    return { size: s, file };
  }
  const CH = 512 * 1024;
  const total = ab.byteLength;
  const note = total > 8 * CH ? new Notice(`Saving ${what} in pieces…`, 0) : null;
  try {
    await ad.writeBinary(path, ab.slice(0, Math.min(CH, total)));
    let last = 0;
    for (let o = CH; o < total; o += CH) {
      await append.call(ad, path, ab.slice(o, Math.min(o + CH, total)));
      const pc = Math.floor((o * 100) / total);
      if (note && pc >= last + 5) {
        last = pc;
        note.setMessage(`Saving ${what} in pieces… ${pc}%`);
      }
    }
  } finally {
    note?.hide();
  }
  if (!file) {
    const f = app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) file = f;
  }
  return { size: await size(), file };
}

export const mb = (n: number) => (n / 1048576).toFixed(1);
