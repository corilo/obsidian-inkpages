// Handwriting to text (roadmap step 16).
//
// Google (recognize.ts) reads one line of writing at a time, so a page or a
// lasso selection is first cut into lines: strokes whose heights overlap belong to the same line (dots and commas join
// the line they sit in), lines are read top to bottom, a few at a time, and
// the results are joined with line breaks. MyScript reads it all at once.
//
// The text of a page is kept with the page (Page.ocr) together with a
// signature of the strokes it was read from: Pages → Search and the index
// note use it, which makes handwriting searchable in Obsidian.

import { App, Modal } from "obsidian";
import { Page, Stroke } from "./model";
import { recognizeHandwriting, readsWholeBlocks, RecOpts } from "./recognize";
import { fingerprint } from "./thumbstore";

type Rec = (strokes: number[][][], w: number, h: number, lang: string, opts?: RecOpts) => Promise<string[]>;
// page coordinates are page pixels: A4 is 1240 wide = 150 per inch
const PAGE_DPI = 150;

// Handwriting: pen strokes (not highlighter, not shapes / ruler lines).
export function writingStrokes(strokes: Stroke[]): Stroke[] {
  return strokes.filter((s) => s.tool === "pen" && s.kind !== "poly" && s.points.length > 0);
}

// Which strokes a text was read from (order-free, cheap).
export function strokesSig(strokes: Stroke[]): string {
  const w = writingStrokes(strokes);
  if (!w.length) return "0";
  const parts = w.map((s) => {
    const a = s.points[0],
      b = s.points[s.points.length - 1];
    return `${s.points.length}:${Math.round(a[0])},${Math.round(a[1])}:${Math.round(b[0])},${Math.round(b[1])}`;
  });
  parts.sort();
  return w.length + "-" + fingerprint(parts.join(";"));
}
export const pageOcrStale = (p: Page) => !p.ocr || p.ocr.sig !== strokesSig(p.strokes);
export const pageHasWriting = (p: Page) => writingStrokes(p.strokes).length > 0;

interface Box {
  s: Stroke;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const boxOf = (s: Stroke): Box => {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of s.points) {
    if (p[0] < x0) x0 = p[0];
    if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[1] > y1) y1 = p[1];
  }
  return { s, x0, y0, x1, y1 };
};
const median = (a: number[]) => {
  const b = a.slice().sort((x, y) => x - y);
  return b.length ? b[Math.floor(b.length / 2)] : 0;
};

// Strokes → lines (top to bottom), each line's strokes left to right.
export function groupLines(strokes: Stroke[]): Stroke[][] {
  const boxes = writingStrokes(strokes).map(boxOf);
  if (!boxes.length) return [];
  // the typical letter height: big strokes (letters, words) set the bands,
  // small ones (dots, accents, commas) join the band they sit in
  const hs = boxes.map((b) => b.y1 - b.y0);
  const typical = Math.max(8, median(hs));
  const big = boxes.filter((b) => b.y1 - b.y0 >= typical * 0.45).sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1));
  const small = boxes.filter((b) => b.y1 - b.y0 < typical * 0.45);
  const lines: { y0: number; y1: number; items: Box[] }[] = [];
  for (const b of big) {
    let best: (typeof lines)[number] | null = null,
      bestOv = 0;
    for (const L of lines) {
      const ov = Math.min(L.y1, b.y1) - Math.max(L.y0, b.y0);
      const frac = ov / Math.min(b.y1 - b.y0 || 1, L.y1 - L.y0 || 1);
      if (frac > 0.35 && frac > bestOv) {
        best = L;
        bestOv = frac;
      }
    }
    if (best) {
      best.items.push(b);
      // the band follows the line's middle, so a long sloping line holds
      // together without swallowing the next one
      const hy = median(best.items.map((x) => x.y1 - x.y0));
      const cy = median(best.items.map((x) => (x.y0 + x.y1) / 2));
      best.y0 = Math.min(cy - hy * 0.6, b.y0 + (b.y1 - b.y0) * 0.25);
      best.y1 = Math.max(cy + hy * 0.6, b.y1 - (b.y1 - b.y0) * 0.25);
    } else lines.push({ y0: b.y0, y1: b.y1, items: [b] });
  }
  for (const b of small) {
    const cy = (b.y0 + b.y1) / 2;
    let best: (typeof lines)[number] | null = null,
      dist = Infinity;
    for (const L of lines) {
      const d = cy < L.y0 ? L.y0 - cy : cy > L.y1 ? cy - L.y1 : 0;
      // horizontally near the line too
      const xs = L.items.map((x) => [x.x0, x.x1]).flat();
      const nearX = b.x1 >= Math.min(...xs) - typical * 2 && b.x0 <= Math.max(...xs) + typical * 2;
      if (nearX && d < dist) {
        dist = d;
        best = L;
      }
    }
    if (best && dist <= typical * 1.2) best.items.push(b);
    else lines.push({ y0: b.y0, y1: b.y1, items: [b] });
  }
  lines.sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1));
  return lines.map((L) => L.items.sort((a, b) => a.x0 - b.x0).map((x) => x.s));
}

// Strokes moved to start near (0, 0), with the size of the box around them.
function inkBox(ss: Stroke[]): [number[][][], number, number] {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const s of ss)
    for (const p of s.points) {
      x0 = Math.min(x0, p[0]);
      y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]);
      y1 = Math.max(y1, p[1]);
    }
  const pad = 10;
  const ink = ss.map((s) => s.points.map((p) => [p[0] - x0 + pad, p[1] - y0 + pad]));
  return [ink, Math.round(x1 - x0 + pad * 2), Math.round(y1 - y0 + pad * 2)];
}

// Read strokes as text (lines joined with "\n"). `onLine` reports progress.
export async function recognizeStrokes(
  strokes: Stroke[],
  lang = "en",
  rec: Rec = recognizeHandwriting,
  onLine?: (done: number, total: number) => void
): Promise<string> {
  // MyScript reads the whole selection in one request and finds the lines
  // itself (better: it sees the context, and it's one request, not one per line)
  if (rec === recognizeHandwriting && readsWholeBlocks()) {
    const ws = writingStrokes(strokes);
    if (!ws.length) return "";
    onLine?.(0, 1);
    const [ink, w, h] = inkBox(ws);
    const c = await rec(ink, w, h, lang, { dpi: PAGE_DPI });
    onLine?.(1, 1);
    return (c[0] || "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l)
      .join("\n");
  }
  const lines = groupLines(strokes);
  const out: string[] = new Array(lines.length).fill("");
  let next = 0,
    done = 0,
    reached = 0; // lines the recognizer answered (with words or without)
  let lastErr = "";
  const work = async () => {
    while (next < lines.length) {
      const k = next++;
      const ss = lines[k];
      const [ink, w, h] = inkBox(ss);
      try {
        const c = await rec(ink, w, h, lang, { dpi: PAGE_DPI });
        out[k] = (c[0] || "").trim();
        reached++;
      } catch (e) {
        out[k] = "";
        lastErr = e instanceof Error ? e.message : String(e);
      }
      done++;
      onLine?.(done, lines.length);
    }
  };
  await Promise.all([work(), work(), work()]);
  // nothing came back at all: say why (a refusal from the recognizer, or the network's
  // own error); an answer with no words is just "no text" for the caller
  if (lines.length && !reached) throw new Error(lastErr || "no answer from the recognizer (offline?)");
  return out.filter((l) => l).join("\n");
}

// The text, editable, with what to do with it.
export interface OcrAction {
  label: string;
  cta?: boolean;
  // opt: whether the dialog's checkbox (if any) is ticked
  run: (text: string, opt: boolean) => void;
}
// A checkbox shown above the buttons that applies to whichever is tapped,
// e.g. "Also add the text to Notebook.md"; save() remembers the choice.
export interface OcrOption {
  label: string;
  checked: boolean;
  save?: (checked: boolean) => void;
}
export class OcrResultModal extends Modal {
  constructor(
    app: App,
    private heading: string,
    private text: string,
    private note: string,
    private actions: OcrAction[],
    private option?: OcrOption
  ) {
    super(app);
  }
  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.addClass("ip-ocr-modal");
    contentEl.createEl("h3", { text: this.heading });
    if (this.note) contentEl.createDiv({ cls: "ip-ocr-note", text: this.note });
    const ta = contentEl.createEl("textarea", { cls: "ip-ocr-text" });
    ta.value = this.text;
    ta.rows = Math.min(14, Math.max(4, this.text.split("\n").length + 1));
    let cb: HTMLInputElement | null = null;
    if (this.option) {
      const lab = contentEl.createEl("label", { cls: "ip-ocr-opt" });
      cb = lab.createEl("input", { type: "checkbox" });
      cb.checked = this.option.checked;
      lab.appendText(" " + this.option.label);
      const opt = this.option;
      cb.onchange = () => opt.save?.(cb!.checked);
    }
    const row = contentEl.createDiv({ cls: "ip-ocr-btns" });
    row.createEl("button", { text: "Close" }).onclick = () => this.close();
    row.createDiv({ cls: "ip-spacer" });
    for (const a of this.actions) {
      const b = row.createEl("button", { text: a.label, cls: a.cta ? "mod-cta" : "" });
      b.onclick = () => {
        a.run(ta.value, !!cb?.checked);
        this.close();
      };
    }
  }
  onClose() {
    this.contentEl.empty();
  }
}
