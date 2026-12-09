// The words printed on a PDF page, with their boxes in page pixels, in
// reading order: for selecting text on PDF pages (look up, copy, highlight).
// pdf.js gives text runs; each run is split into words with widths in
// proportion to their characters (close enough to pick and highlight).

import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.js";

export interface PdfWord {
  t: string; // the word as printed
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  line: number; // runs on the same baseline share a line number
  gap: boolean; // a space (or a new line) comes before this word
}

const pdfjs: any = (pdfjsLib as any).default ?? pdfjsLib;

export async function pdfPageWords(doc: any, pageNumber: number, pageW: number): Promise<PdfWord[]> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: pageW / base.width });
  const tc = await page.getTextContent();
  return wordsFromItems(tc.items || [], vp.transform, vp.scale);
}

// (exported for tests) items: pdf.js text items; m: the viewport transform
export function wordsFromItems(items: any[], m: number[], scale: number): PdfWord[] {
  const mul = (a: number[], b: number[]) => [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
  const runs: { s: string; x: number; y: number; w: number; h: number }[] = [];
  for (const it of items) {
    if (typeof it.str !== "string" || !it.str.trim() || !it.transform) continue;
    const tx = pdfjs?.Util?.transform ? pdfjs.Util.transform(m, it.transform) : mul(m, it.transform);
    const h = Math.hypot(tx[2], tx[3]) || 10;
    // only horizontal text (rotated runs are rare in the documents this is for)
    if (Math.abs(tx[1]) > Math.abs(tx[0]) * 0.2) continue;
    const w = (it.width || 0) * scale || it.str.length * h * 0.5;
    runs.push({ s: it.str, x: tx[4], y: tx[5], w, h });
  }
  // pdf.js keeps the document's own order, which is the reading order in
  // nearly all PDFs (columns included); a new baseline starts a new line
  const out: PdfWord[] = [];
  let line = -1;
  let lastY = -Infinity;
  let lastH = 0;
  let lastX1 = -Infinity;
  for (const r of runs) {
    const newLine = Math.abs(r.y - lastY) >= Math.min(r.h, lastH || r.h) * 0.5;
    if (newLine) {
      line++;
      lastY = r.y;
      lastH = r.h;
      lastX1 = -Infinity;
    }
    const n = r.s.length;
    const re = /\S+/g;
    let mm: RegExpExecArray | null;
    let first = true;
    while ((mm = re.exec(r.s))) {
      const a = r.x + (r.w * mm.index) / n;
      const b = r.x + (r.w * (mm.index + mm[0].length)) / n;
      // runs often break inside a word: glue on when there's no space
      const touching = first && mm.index === 0 && !newLine && a - lastX1 < r.h * 0.15;
      const prev = out[out.length - 1];
      if (touching && prev) {
        prev.t += mm[0];
        prev.x1 = Math.max(prev.x1, b);
        prev.y0 = Math.min(prev.y0, r.y - r.h * 0.85);
        prev.y1 = Math.max(prev.y1, r.y + r.h * 0.2);
      } else {
        out.push({ t: mm[0], x0: a, y0: r.y - r.h * 0.85, x1: b, y1: r.y + r.h * 0.2, line, gap: !first || mm.index > 0 || newLine || a - lastX1 >= r.h * 0.15 });
      }
      first = false;
    }
    lastX1 = r.x + r.w;
  }
  return out;
}

// The word at (x, y), or the nearest one on that line within a short reach.
export function wordAt(words: PdfWord[], x: number, y: number, reach = 24): number {
  let best = -1;
  let bd = Infinity;
  words.forEach((w, i) => {
    const dx = x < w.x0 ? w.x0 - x : x > w.x1 ? x - w.x1 : 0;
    const dy = y < w.y0 ? w.y0 - y : y > w.y1 ? y - w.y1 : 0;
    const d = dx + dy * 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return bd <= reach ? best : -1;
}

// The selected words as text: spaces where the page has them, a space at
// line ends (a hyphen at a line end joins the halves of the word).
export function wordsText(words: PdfWord[], from: number, to: number): string {
  let s = "";
  for (let i = from; i <= to; i++) {
    const w = words[i];
    if (i > from) {
      const prev = words[i - 1];
      if (w.line !== prev.line) {
        if (/[A-Za-z]-$/.test(s)) s = s.slice(0, -1);
        else s += " ";
      } else if (w.gap) s += " ";
    }
    s += w.t;
  }
  return s;
}

// One rectangle per line, covering the words from..to.
export function lineBoxes(words: PdfWord[], from: number, to: number): number[][] {
  const boxes = new Map<number, number[]>();
  for (let i = from; i <= to; i++) {
    const w = words[i];
    const b = boxes.get(w.line);
    if (!b) boxes.set(w.line, [w.x0, w.y0, w.x1, w.y1]);
    else {
      b[0] = Math.min(b[0], w.x0);
      b[1] = Math.min(b[1], w.y0);
      b[2] = Math.max(b[2], w.x1);
      b[3] = Math.max(b[3], w.y1);
    }
  }
  return [...boxes.values()];
}
