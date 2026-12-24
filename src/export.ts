// Export / flatten a notebook to a single PDF using pdf-lib.
//  - Imported PDF pages are copied through and the handwriting is drawn on top.
//  - Template pages are drawn as vector lines + handwriting.
// No web worker is involved here, so export works even if live PDF preview
// has trouble on a given device.

import {
  PDFDocument,
  rgb,
  LineCapStyle,
  StandardFonts,
  pushGraphicsState,
  popGraphicsState,
  rectangle,
  clip,
  endPath,
  PDFName,
  PDFHexString,
  PDFNull,
  PDFFont,
  PDFPage,
} from "pdf-lib";
import { drawTablePdf, paperOf } from "./tables";
import { Notebook, Page, PAGE_PT, PX_TO_PT, TEXT_SPACING, HL_ALPHA } from "./model";
import { geometryForPage, areaLines } from "./templates";
import { penPathRuns, polylinePath, penOpts, pencilFlatColor } from "./ink";
import { hiddenLayers, strokeVisible } from "./layers";
import { addInkAnnots, stripConvertedAnnots } from "./annots";

export interface ExportOpts {
  // "flat": handwriting drawn into the page (looks the same everywhere).
  // "annots": handwriting as editable PDF ink annotations (NeoReader,
  // Acrobat, Xodo… can show, move and erase them).
  ink?: "flat" | "annots";
  // only these pages (0-based indices into nb.pages), in this order
  only?: number[];
}

function hexToRgb(hex: string) {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  if (isNaN(n)) return rgb(0, 0, 0);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function scalePath(d: string, scale: number): string {
  // d is a sequence of commands/numbers separated by spaces. Scale numbers.
  return d
    .split(" ")
    .map((tok) => {
      const num = Number(tok);
      return isNaN(num) ? tok : (num * scale).toFixed(2);
    })
    .join(" ");
}

function drawPageStrokes(page: PDFPage, p: Page, scale: number) {
  const Hpt = page.getHeight();
  const hidden = hiddenLayers(p); // hidden layers are left out of the PDF
  for (const s of p.strokes) {
    if (!s.points.length || !strokeVisible(hidden, s)) continue;
    if (s.tool === "highlighter") {
      const d = scalePath(polylinePath(s.points), scale);
      page.drawSvgPath(d, {
        x: 0,
        y: Hpt,
        borderColor: hexToRgb(s.color),
        borderWidth: Math.max(0.5, s.size * scale),
        borderLineCap: LineCapStyle.Round,
        borderOpacity: 0.33,
      });
    } else if (s.kind === "poly") {
      const d = scalePath(polylinePath(s.points), scale);
      page.drawSvgPath(d, {
        x: 0,
        y: Hpt,
        borderColor: hexToRgb(s.color),
        borderWidth: Math.max(0.4, s.size * scale),
        borderLineCap: LineCapStyle.Round,
      });
    } else {
      // same pieces/widths as the on-screen renderer (ink.ts)
      // (pencil grain is approximated by a lighter solid colour per level)
      const col = hexToRgb(s.color);
      const pencil = s.pen === "pencil";
      for (const run of penPathRuns(s.points, s.size, penOpts(s.ps ?? 1, s.pen ?? "ballpoint"))) {
        page.drawSvgPath(scalePath(run.d, scale), {
          x: 0,
          y: Hpt,
          borderColor: pencil ? hexToRgb(pencilFlatColor(s.color, run.lvl)) : col,
          borderWidth: Math.max(0.3, run.w * scale),
          borderLineCap: LineCapStyle.Round,
        });
      }
    }
  }
}

// Small raised digits (verse numbers): the standard PDF fonts only have ¹²³,
// so all of them are drawn as ordinary digits, smaller and higher.
const RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const RAISED_SIZE = 0.62;
function runs(line: string): { text: string; raised: boolean }[] {
  return line
    .split(/([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/)
    .filter(Boolean)
    .map((t) =>
      RAISED.includes(t[0])
        ? { text: t.replace(/./g, (d) => String(RAISED.indexOf(d))), raised: true }
        : { text: t, raised: false }
    );
}
const lineWidth = (font: PDFFont, line: string, size: number) =>
  runs(line).reduce((w, r) => w + font.widthOfTextAtSize(r.text, r.raised ? size * RAISED_SIZE : size), 0);

function wrapLine(font: PDFFont, text: string, size: number, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    if (!para.trim()) {
      out.push("");
      continue;
    }
    const words = para.split(/[ \t]+/); // (not at a no-break space)
    let line = "";
    for (const w of words) {
      const trial = line ? line + " " + w : w;
      if (lineWidth(font, trial, size) > maxW && line) {
        out.push(line);
        line = w;
      } else {
        line = trial;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

// Text a standard PDF font can draw (Latin letters); others become "?"
// instead of failing the whole export.
function safeText(font: PDFFont, raw: string): string {
  const s = raw.replace(/[\u2000-\u200a\u202f]/g, "\u00a0"); // thin and other spaces
  try {
    font.widthOfTextAtSize(s, 10);
    return s;
  } catch {
    return Array.from(s)
      .map((ch) => {
        if (RAISED.includes(ch)) return ch; // (drawn as digits, see runs)
        try {
          font.widthOfTextAtSize(ch, 10);
          return ch;
        } catch {
          return "?";
        }
      })
      .join("");
  }
}

type FontFor = (serif: boolean, bold: boolean, italic: boolean) => Promise<PDFFont>;

async function drawPageTexts(page: PDFPage, p: Page, scale: number, fontFor: FontFor) {
  const Hpt = page.getHeight();
  for (const tb of p.texts || []) {
    if (!tb.text) continue;
    const font = await fontFor(tb.serif !== false, !!tb.bold, !!tb.italic);
    const size = Math.max(4, tb.size * scale);
    const maxW = Math.max(10, tb.w * scale);
    const lines = wrapLine(font, safeText(font, tb.text), size, maxW);
    const lineH = size * (tb.spacing || TEXT_SPACING);
    const x = tb.x * scale;
    if (tb.hl) {
      // the highlight behind the box, as on screen
      const h = lines.length * lineH;
      page.drawRectangle({ x, y: Hpt - tb.y * scale - h, width: maxW, height: h, color: hexToRgb(tb.hl), opacity: HL_ALPHA });
    }
    // first baseline as before v0.35 (top + size), moved by half of any
    // extra line spacing (the browser puts half the leading above a line)
    let y = Hpt - tb.y * scale - size - (lineH - size * TEXT_SPACING) / 2;
    for (const ln of lines) {
      if (ln) {
        const w = lineWidth(font, ln, size);
        const dx = tb.align === "right" ? maxW - w : tb.align === "center" ? (maxW - w) / 2 : 0;
        let at = x + Math.max(0, dx);
        for (const r of runs(ln)) {
          const s = r.raised ? size * RAISED_SIZE : size;
          page.drawText(r.text, { x: at, y: r.raised ? y + size * 0.33 : y, size: s, font, color: hexToRgb(tb.color) });
          at += font.widthOfTextAtSize(r.text, s);
        }
      }
      y -= lineH;
    }
  }
}

async function drawPageImages(
  out: PDFDocument,
  page: PDFPage,
  p: Page,
  scale: number,
  readBinary?: (path: string) => Promise<ArrayBuffer | null>
) {
  if (!readBinary || !p.images || !p.images.length) return;
  const Hpt = page.getHeight();
  for (const im of p.images) {
    try {
      const bytes = await readBinary(im.path);
      if (!bytes) continue;
      const lower = im.path.toLowerCase();
      const embedded =
        lower.endsWith(".jpg") || lower.endsWith(".jpeg")
          ? await out.embedJpg(bytes)
          : await out.embedPng(bytes);
      const c = im.crop;
      if (!c) {
        page.drawImage(embedded, {
          x: im.x * scale,
          y: Hpt - (im.y + im.h) * scale,
          width: im.w * scale,
          height: im.h * scale,
        });
        continue;
      }
      // cropped: the whole picture, placed so the kept part fills the box,
      // clipped to the box
      const bx = im.x * scale,
        by = Hpt - (im.y + im.h) * scale,
        bw = im.w * scale,
        bh = im.h * scale;
      const fw = bw / c.w,
        fh = bh / c.h;
      page.pushOperators(pushGraphicsState(), rectangle(bx, by, bw, bh), clip(), endPath());
      page.drawImage(embedded, {
        x: bx - c.x * fw,
        // PDF y runs up: the picture's bottom is below the box by the part
        // cut off at the bottom
        y: by - (1 - c.y - c.h) * fh,
        width: fw,
        height: fh,
      });
      page.pushOperators(popGraphicsState());
    } catch (e) {
      console.error("InkPages export: could not embed image", im.path, e);
    }
  }
}

function drawLinesPdf(page: PDFPage, lines: ReturnType<typeof areaLines>, scale: number) {
  const Hpt = page.getHeight();
  for (const l of lines) {
    page.drawLine({
      start: { x: l.x1 * scale, y: Hpt - l.y1 * scale },
      end: { x: l.x2 * scale, y: Hpt - l.y2 * scale },
      thickness: Math.max(0.3, l.width * scale),
      color: hexToRgb(l.color),
      dashArray: l.dash ? l.dash.map((n) => n * scale) : undefined,
    });
  }
}

async function drawTemplate(
  out: PDFDocument,
  page: PDFPage,
  p: Page,
  scale: number,
  fontFor: FontFor,
  readBinary?: (path: string) => Promise<ArrayBuffer | null>
) {
  const Hpt = page.getHeight();
  if (p.bgColor && p.bgColor.toLowerCase() !== "#ffffff")
    page.drawRectangle({ x: 0, y: 0, width: page.getWidth(), height: Hpt, color: hexToRgb(p.bgColor) });
  // a user's own template image fills the page
  if (p.template === "image" && p.bgImage && readBinary) {
    try {
      const bytes = await readBinary(p.bgImage);
      if (bytes) {
        const lower = p.bgImage.toLowerCase();
        const img =
          lower.endsWith(".jpg") || lower.endsWith(".jpeg")
            ? await out.embedJpg(bytes)
            : await out.embedPng(bytes);
        page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: Hpt });
      }
    } catch (e) {
      console.error("InkPages export: could not embed template image", p.bgImage, e);
    }
  }
  const g = geometryForPage(p);
  drawLinesPdf(page, g.lines, scale);
  for (const d of g.dots) {
    page.drawCircle({
      x: d.x * scale,
      y: Hpt - d.y * scale,
      size: Math.max(0.3, d.r * scale),
      color: hexToRgb(d.color),
    });
  }
  for (const t of g.texts) {
    const size = Math.max(3, t.size * scale);
    const font = await fontFor(false, !!t.bold, false);
    const tw = font.widthOfTextAtSize(t.text, size);
    const x =
      t.align === "center" ? t.x * scale - tw / 2 : t.align === "right" ? t.x * scale - tw : t.x * scale;
    page.drawText(t.text, { x, y: Hpt - t.y * scale, size, font, color: hexToRgb(t.color) });
  }
}

// PDF page number → its copy, for every PDF page the notebook uses, in one
// batch. Empty (each page is then copied on its own) if that fails.
// (A page used twice can't come from the same batch: both copies would share
// one content stream, and the ink of one would show on the other.)
export async function copyAllPdfPages(out: PDFDocument, srcDoc: PDFDocument | null, pages: Page[]): Promise<Map<number, PDFPage>> {
  const ready = new Map<number, PDFPage>();
  if (!srcDoc) return ready;
  const n = srcDoc.getPageCount();
  const want = [
    ...new Set(pages.filter((p) => p.kind === "pdf" && p.pdfPage && p.pdfPage <= n).map((p) => p.pdfPage)),
  ];
  if (!want.length) return ready;
  try {
    const got = await out.copyPages(srcDoc, want.map((i) => i - 1));
    want.forEach((i, k) => ready.set(i, got[k]));
  } catch (e) {
    console.error("InkPages export: copying the PDF's pages together failed; copying one by one", e);
  }
  return ready;
}

export async function exportNotebookToPdf(
  nb: Notebook,
  sourceBytes: ArrayBuffer | null,
  readBinary?: (path: string) => Promise<ArrayBuffer | null>,
  opts: ExportOpts = {}
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const asAnnots = opts.ink === "annots";
  const ink = (page: PDFPage, p: Page, scale: number) =>
    asAnnots ? addInkAnnots(out, page, p, scale) : drawPageStrokes(page, p, scale);
  const font = await out.embedFont(StandardFonts.TimesRoman);
  const labelFont = await out.embedFont(StandardFonts.Helvetica);
  // text boxes: serif / sans × bold × italic, each embedded when first used
  const fonts = new Map<string, PDFFont>([["s00", font], ["h00", labelFont]]);
  const fontFor: FontFor = async (serif, bold, italic) => {
    const k = (serif ? "s" : "h") + (bold ? 1 : 0) + (italic ? 1 : 0);
    if (!fonts.has(k)) {
      const S = StandardFonts;
      const name = serif
        ? bold
          ? italic ? S.TimesRomanBoldItalic : S.TimesRomanBold
          : S.TimesRomanItalic
        : bold
          ? italic ? S.HelveticaBoldOblique : S.HelveticaBold
          : S.HelveticaOblique;
      fonts.set(k, await out.embedFont(name));
    }
    return fonts.get(k);
  };
  // tables: only embedded when a page has one
  let boldFont: PDFFont | null = null;
  const tables = async (pg: PDFPage, p: Page, scale: number) => {
    if (!p.tables || !p.tables.length) return;
    if (!boldFont) boldFont = await out.embedFont(StandardFonts.HelveticaBold);
    for (const t of p.tables) drawTablePdf(pg, t, scale, labelFont, boldFont, paperOf(p.bgColor));
  };

  let srcDoc: PDFDocument | null = null;
  if (sourceBytes) {
    try {
      srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    } catch (e) {
      console.error("InkPages export: could not load source PDF", e);
      srcDoc = null;
    }
  }

  const sizePt = PAGE_PT.a4;

  // Copy all the PDF pages the notebook uses in ONE call: pdf-lib copies a
  // page's fonts and images again for every copyPages call, so copying a
  // book page by page made every page carry its own copy of the book's fonts
  // (a 400-page novel came out at 165 MB, too big for a tablet to save).
  const chosen = opts.only ? opts.only.filter((i) => nb.pages[i]) : nb.pages.map((_, i) => i);
  const ready = await copyAllPdfPages(out, srcDoc, chosen.map((i) => nb.pages[i]));
  // bookmarked / titled pages → the PDF's outline (bookmarks)
  const marks: { title: string; page: PDFPage }[] = [];
  const mark = (p: Page, pg: PDFPage) => {
    if (!p.bookmark && !p.title) return;
    const n = nb.pages.indexOf(p) + 1;
    marks.push({ title: p.title ? `${p.title} (p. ${n})` : `Page ${n}`, page: pg });
  };

  // A page added to a PDF notebook comes out the size of the PDF page
  // nearest to it (the book's own size), its content fitted in, not A4.
  const pdfCount = srcDoc ? srcDoc.getPageCount() : 0;
  const pdfSizeAt = (i: number): { w: number; h: number } | null => {
    const ps = nb.pages;
    for (let d = 0; d < ps.length; d++) {
      for (const q of [ps[i - d], ps[i + d]]) {
        if (q && q.kind === "pdf" && q.pdfPage && q.pdfPage <= pdfCount) {
          try {
            const sp = srcDoc.getPage(q.pdfPage - 1);
            const turned = ((sp.getRotation().angle % 180) + 180) % 180 === 90;
            const { width, height } = sp.getSize();
            return turned ? { w: height, h: width } : { w: width, h: height };
          } catch {
            /* next */
          }
        }
      }
    }
    return null;
  };

  for (const pi of chosen) {
    const p = nb.pages[pi];
    if (p.kind === "pdf" && srcDoc && p.pdfPage) {
      try {
        // the 2nd use of a PDF page gets a copy of its own
        let copied = ready.get(p.pdfPage);
        if (copied) ready.delete(p.pdfPage);
        else [copied] = await out.copyPages(srcDoc, [p.pdfPage - 1]);
        out.addPage(copied);
        // its annotations are already strokes in the notebook
        if (nb.source?.annotsImported) stripConvertedAnnots(copied);
        const scale = copied.getWidth() / p.w;
        drawLinesPdf(copied, areaLines(p), scale);
        await drawPageImages(out, copied, p, scale, readBinary);
        await tables(copied, p, scale);
        ink(copied, p, scale);
        await drawPageTexts(copied, p, scale, fontFor);
        mark(p, copied);
        continue;
      } catch (e) {
        console.error("InkPages export: failed to copy PDF page", p.pdfPage, e);
        // fall through to a blank page so strokes are not lost
      }
    }

    // template page (or fallback)
    // each page keeps its own size/orientation (page px at 150 dpi -> pt);
    // in a PDF notebook: the size of the nearest PDF page
    const fit = pdfSizeAt(pi);
    const k = fit && p.w && p.h ? Math.min(fit.w / p.w, fit.h / p.h) : PX_TO_PT;
    const page = out.addPage(
      p.w && p.h ? [p.w * k, p.h * k] : [sizePt.w, sizePt.h]
    );
    const scale = page.getWidth() / p.w;
    if (p.kind === "template") await drawTemplate(out, page, p, scale, fontFor, readBinary);
    await drawPageImages(out, page, p, scale, readBinary);
    await tables(page, p, scale);
    ink(page, p, scale);
    await drawPageTexts(page, p, scale, fontFor);
    if (fit && p.w && p.h) {
      // the sheet is the PDF page's size; the content sits centred across,
      // from the top (a page of the same shape fills it exactly)
      const cw = page.getWidth(),
        ch = page.getHeight();
      const dx = Math.max(0, (fit.w - cw) / 2);
      const dy = Math.max(0, fit.h - ch);
      if (dx > 0.01 || dy > 0.01) {
        page.setMediaBox(-dx, -dy, fit.w, fit.h);
        page.setCropBox(-dx, -dy, fit.w, fit.h);
      }
    }
    mark(p, page);
  }
  addOutline(out, marks);

  return out.save();
}

// A flat outline (the bookmarks a PDF reader lists) pointing at pages.
export function addOutline(out: PDFDocument, items: { title: string; page: PDFPage }[]) {
  if (!items.length) return;
  const ctx = out.context;
  const rootRef = ctx.nextRef();
  const refs = items.map(() => ctx.nextRef());
  items.forEach((it, k) => {
    const d = ctx.obj({});
    d.set(PDFName.of("Title"), PDFHexString.fromText(it.title));
    d.set(PDFName.of("Parent"), rootRef);
    d.set(PDFName.of("Dest"), ctx.obj([it.page.ref, PDFName.of("XYZ"), PDFNull, PDFNull, PDFNull]));
    if (k > 0) d.set(PDFName.of("Prev"), refs[k - 1]);
    if (k < items.length - 1) d.set(PDFName.of("Next"), refs[k + 1]);
    ctx.assign(refs[k], d);
  });
  const root = ctx.obj({});
  root.set(PDFName.of("Type"), PDFName.of("Outlines"));
  root.set(PDFName.of("First"), refs[0]);
  root.set(PDFName.of("Last"), refs[refs.length - 1]);
  root.set(PDFName.of("Count"), ctx.obj(items.length));
  ctx.assign(rootRef, root);
  out.catalog.set(PDFName.of("Outlines"), rootRef);
}
