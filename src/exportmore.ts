import { App, Modal, Platform, TFile } from "obsidian";
import { Notebook, Page } from "./model";
import { tableMarkdown, tableHasText } from "./tables";
import { fullUri } from "./savefile";

// Export options (roadmap step 19): a page or pages, PNG per page, the
// notebook's text as Markdown, and the system share sheet.

// "3", "2-5", "1, 4-6, 9-" (to the end), "-3" (from the start) → 0-based
// page indices in order, without repeats; null when it names no page or a
// page past the end.
export function parsePageRange(s: string, n: number): number[] | null {
  const out = new Set<number>();
  const parts = s.split(/[,;\s]+/).filter(Boolean);
  if (!parts.length) return null;
  for (const part of parts) {
    const m = /^(\d*)\s*[-–]\s*(\d*)$/.exec(part);
    let a: number, b: number;
    if (m) {
      if (!m[1] && !m[2]) return null;
      a = m[1] ? +m[1] : 1;
      b = m[2] ? +m[2] : n;
    } else if (/^\d+$/.test(part)) a = b = +part;
    else return null;
    if (a < 1 || b > n || a > b) return null;
    for (let i = a; i <= b; i++) out.add(i - 1);
  }
  return [...out].sort((x, y) => x - y);
}

// "p. 3", "p. 2-5", "p. 1, 4-6"
export function rangeLabel(idx: number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1] === idx[j] + 1) j++;
    runs.push(j > i ? `${idx[i] + 1}-${idx[j] + 1}` : `${idx[i] + 1}`);
    i = j + 1;
  }
  return "p. " + runs.join(", ");
}

// The notebook's words as Markdown: per page its title, typed text (in
// reading order), tables and handwriting recognised as text. Pages without
// words are left out (their numbers stay the notebook's).
export function notebookMarkdown(nb: Notebook, title: string, only?: number[]): string {
  const out: string[] = [`# ${title}`, ""];
  let any = false;
  const idx = only ?? nb.pages.map((_, i) => i);
  for (const i of idx) {
    const p = nb.pages[i];
    if (!p) continue;
    const body = pageMarkdown(p);
    if (!body.length && !p.title) continue;
    any = true;
    out.push(`## Page ${i + 1}${p.title ? ` — ${p.title}` : ""}`, "");
    if (p.tags && p.tags.length) out.push(p.tags.map((t) => "#" + t.replace(/^#/, "").replace(/\s+/g, "-")).join(" "), "");
    out.push(...body);
  }
  return any ? out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n" : "";
}

function pageMarkdown(p: Page): string[] {
  const out: string[] = [];
  // text boxes and tables, top to bottom (left to right on the same line)
  type Item = { y: number; x: number; lines: string[] };
  const items: Item[] = [];
  for (const tb of p.texts || []) {
    const t = tb.text.trim();
    if (t) items.push({ y: tb.y, x: tb.x, lines: [t, ""] });
  }
  for (const t of p.tables || []) if (tableHasText(t)) items.push({ y: t.y, x: t.x, lines: [...tableMarkdown(t), ""] });
  items.sort((a, b) => (Math.abs(a.y - b.y) < 12 ? a.x - b.x : a.y - b.y));
  for (const it of items) out.push(...it.lines);
  const ocr = p.ocr?.text.trim();
  if (ocr) out.push("*Handwriting:*", "", ...ocr.split("\n").map((l) => "> " + l), "");
  return out;
}

// Pages of a PDF (an export) as PNG pictures, `width` pixels wide each.
// `crop` (in the page's own pixels, `pageW` wide): only that part.
export async function pdfPagesToPng(
  bytes: Uint8Array,
  widths: number[],
  each: (i: number, png: ArrayBuffer) => Promise<void>,
  crop?: { box: number[]; pageW: number }
): Promise<void> {
  const { loadPdf, renderPdfPage } = await import("./pdfjs");
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const { doc } = await loadPdf(ab);
  try {
    for (let i = 0; i < doc.numPages; i++) {
      let cv = document.createElement("canvas");
      await renderPdfPage(doc, i + 1, cv, Math.max(16, Math.round(widths[i] ?? widths[0] ?? 1240)), true);
      if (crop) {
        const k = cv.width / crop.pageW;
        const [x0, y0, x1, y1] = crop.box.map((v) => v * k);
        const sx = Math.max(0, Math.floor(x0)),
          sy = Math.max(0, Math.floor(y0));
        const sw = Math.max(1, Math.min(cv.width, Math.ceil(x1)) - sx),
          sh = Math.max(1, Math.min(cv.height, Math.ceil(y1)) - sy);
        const c2 = document.createElement("canvas");
        c2.width = sw;
        c2.height = sh;
        c2.getContext("2d")!.drawImage(cv, sx, sy, sw, sh, 0, 0, sw, sh);
        cv = c2;
      }
      const png: ArrayBuffer | null = await new Promise((res) =>
        cv.toBlob((b) => (b ? b.arrayBuffer().then(res, () => res(null)) : res(null)), "image/png")
      );
      cv.width = cv.height = 0;
      if (!png) throw new Error(`page ${i + 1} could not be drawn as a picture`);
      await each(i, png);
    }
  } finally {
    try {
      await doc.destroy();
    } catch (_) {
      /* gone */
    }
  }
}

// ---- share ----------------------------------------------------------------------
type CapShare = { share(o: { title?: string; url?: string; files?: string[]; dialogTitle?: string }): Promise<unknown> };
type CapFsLite = {
  copy?(o: { from: string; to: string; toDirectory?: string }): Promise<unknown>;
  getUri?(o: { path: string; directory: string }): Promise<{ uri: string }>;
  deleteFile?(o: { path: string; directory?: string }): Promise<unknown>;
};
const MIME: Record<string, string> = { pdf: "application/pdf", png: "image/png", md: "text/markdown" };

// Hand a vault file to the system share sheet (mobile), or show it in the
// file manager (desktop). Says how, or why not.
export async function shareFile(app: App, f: TFile): Promise<{ ok: boolean; how: string }> {
  const w = window as unknown as { Capacitor?: { Plugins?: { Share?: CapShare; Filesystem?: CapFsLite } } };
  if (!Platform.isMobile) {
    const a = app as unknown as { showInFolder?: (p: string) => unknown };
    if (typeof a.showInFolder === "function") {
      await a.showInFolder(f.path);
      return { ok: true, how: "shown in its folder" };
    }
  }
  const errs: string[] = [];
  // 1. the browser's own share sheet (iOS, newer WebViews)
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (typeof nav.share === "function" && typeof nav.canShare === "function") {
    try {
      const bytes = await app.vault.readBinary(f);
      const file = new File([bytes], f.name, { type: MIME[f.extension] || "application/octet-stream" });
      if (nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], title: f.basename });
        return { ok: true, how: "shared" };
      }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return { ok: true, how: "share cancelled" };
      errs.push(String((e as Error)?.message || e));
    }
  }
  // 2. Android: Capacitor's share plugin, with the file, or a copy of it in
  //    the app's own storage (which every share target can read)
  const sh = w.Capacitor?.Plugins?.Share;
  if (sh && typeof sh.share === "function") {
    const uri = fullUri(app.vault.adapter as never, f.path);
    const fs = w.Capacitor?.Plugins?.Filesystem;
    const tries: (() => Promise<string | null>)[] = [
      async () => uri,
      async () => {
        if (!uri || !fs?.copy || !fs.getUri) return null;
        const tmp = `inkpages-share/${f.name}`;
        await fs.copy({ from: uri, to: tmp, toDirectory: "CACHE" });
        return (await fs.getUri({ path: tmp, directory: "CACHE" })).uri;
      },
    ];
    for (const t of tries) {
      try {
        const u = await t();
        if (!u) continue;
        await sh.share({ title: f.basename, files: [u], dialogTitle: `Share ${f.name}` });
        return { ok: true, how: "shared" };
      } catch (e) {
        const m = String((e as Error)?.message || e);
        if (/cancel/i.test(m)) return { ok: true, how: "share cancelled" };
        errs.push(m);
      }
    }
  }
  return {
    ok: false,
    how: errs.length ? `sharing failed (${errs[errs.length - 1]})` : "this device offers Obsidian no share sheet",
  };
}

// ---- pick pages -----------------------------------------------------------------
export class PageRangeModal extends Modal {
  constructor(
    app: App,
    private heading: string,
    private n: number,
    private value: string,
    private onPick: (idx: number[]) => void
  ) {
    super(app);
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("ip-confirm");
    contentEl.createEl("h3", { text: this.heading });
    contentEl.createEl("p", {
      text: `Pages 1–${this.n}: e.g. 3, or 2-5, or 1, 4-6, 9- (to the end).`,
      cls: "setting-item-description",
    });
    const inp = contentEl.createEl("input", { cls: "ip-title-input", attr: { type: "text", placeholder: "2-5" } });
    inp.value = this.value;
    const err = contentEl.createEl("p", { cls: "ip-range-err" });
    const row = contentEl.createDiv({ cls: "ip-confirm-row" });
    row.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    const go = row.createEl("button", { text: "Export", cls: "mod-cta" });
    const done = () => {
      const idx = parsePageRange(inp.value, this.n);
      if (!idx) {
        err.setText(`That isn't a page range in 1–${this.n}.`);
        return;
      }
      this.close();
      this.onPick(idx);
    };
    go.onclick = done;
    inp.onkeydown = (e) => {
      if (e.key === "Enter") done();
    };
    window.setTimeout(() => inp.select(), 30);
  }
  onClose() {
    this.contentEl.empty();
  }
}
