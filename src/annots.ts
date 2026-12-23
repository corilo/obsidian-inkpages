// PDF annotations <-> InkPages strokes.
//
// BOOX NeoReader (firmware 3.2+), Acrobat, Xodo… save handwriting in a PDF as
// standard *annotations* (Ink, Highlight, shapes, FreeText). This module
//  - reads those annotations from a PDF page as editable InkPages strokes and
//    text boxes (import), and
//  - writes InkPages strokes into an exported PDF as real Ink annotations
//    with an appearance that looks exactly like the on-screen ink (export),
//    so another app shows them as annotations rather than flattened print.
//
// Round trip: every exported annotation carries
//   /Contents "inkpages:<p|h>:<hash of the stroke's points>"
// When that PDF comes back, an annotation whose hash matches a stroke already
// on the page and sits where that stroke sits is skipped (unchanged); one that
// was moved replaces the original stroke; everything else is new ink.

import { PDFDocument, PDFHexString, PDFName, PDFPage, PDFString, PDFDict } from "pdf-lib";
import type { PdfDoc } from "./pdfjs";
import { Page, Stroke, TextBox, uid } from "./model";
import { penPathRuns, polylinePath, penOpts, pencilFlatColor } from "./ink";
import { hiddenLayers, strokeVisible } from "./layers";

// pdf.js AnnotationType values
const T = {
  FREETEXT: 3,
  LINE: 4,
  SQUARE: 5,
  CIRCLE: 6,
  POLYGON: 7,
  POLYLINE: 8,
  HIGHLIGHT: 9,
  UNDERLINE: 10,
  SQUIGGLY: 11,
  STRIKEOUT: 12,
  INK: 15,
} as const;

// Annotation subtypes that become strokes / text when imported. When a
// notebook's PDF has had its annotations imported, these are hidden on the
// page background and left out of exports so they don't appear twice.
export const CONVERTED_SUBTYPES = new Set([
  "Ink",
  "Highlight",
  "Underline",
  "Squiggly",
  "StrikeOut",
  "Line",
  "Square",
  "Circle",
  "Polygon",
  "PolyLine",
  "FreeText",
]);

// What pdf.js says about an annotation (the fields used here). Points come as
// one flat list: x, y, x, y…
interface PdfAnnot {
  annotationType: number;
  hidden?: boolean;
  color?: ArrayLike<number> | null;
  borderStyle?: { width?: number };
  contentsObj?: { str?: string };
  rect?: number[];
  inkLists?: ArrayLike<number>[];
  quadPoints?: ArrayLike<number> | null; // 8 numbers each
  vertices?: ArrayLike<number> | null;
  defaultAppearanceData?: { fontSize?: number; fontColor?: ArrayLike<number> };
}

export const OWN_PREFIX = "inkpages:";

// ---- shared helpers ---------------------------------------------------------

// Short, stable fingerprint of a stroke's geometry (page pixels, 1 decimal).
export function strokeHash(points: number[][]): string {
  let h = 0x811c9dc5;
  for (const p of points) {
    const s = p[0].toFixed(1) + "," + p[1].toFixed(1) + ";";
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h.toString(36) + "." + points.length;
}

function bboxOf(points: number[][]) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of points) {
    if (p[0] < x0) x0 = p[0];
    if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[1] > y1) y1 = p[1];
  }
  return { x0, y0, x1, y1 };
}

function toHex(c: ArrayLike<number> | null | undefined, fallback = "#111111") {
  if (!c || c.length < 3) return fallback;
  return "#" + [c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

function hexToRgb01(hex: string): [number, number, number] {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  if (isNaN(n)) return [0, 0, 0];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ---- import -----------------------------------------------------------------

export interface PageAnnotImport {
  strokes: Stroke[]; // new strokes (no layer set yet)
  texts: TextBox[];
  replaced: Stroke[]; // existing strokes the PDF moved/edited (remove these)
  moved: Stroke[]; // …and their new versions (same look and layer)
  unchanged: number; // InkPages' own ink that came back untouched
  skipped: number; // annotation kinds we don't convert (notes, links…)
  found: boolean; // the page had any convertible annotation at all
}

// Read one PDF page's markup annotations, in the InkPages page `p`'s pixel
// space. `doc` is a pdf.js document.
export async function readPageAnnots(doc: PdfDoc, pdfPage: number, p: Page): Promise<PageAnnotImport> {
  const res: PageAnnotImport = { strokes: [], texts: [], replaced: [], moved: [], unchanged: 0, skipped: 0, found: false };
  const page = await doc.getPage(pdfPage);
  const base = page.getViewport({ scale: 1 });
  const scale = p.w / base.width;
  const vp = page.getViewport({ scale });
  const pt = (x: number, y: number): number[] => {
    const [a, b] = vp.convertToViewportPoint(x, y) as [number, number];
    return [a, b, 0.5];
  };
  const ptsOf = (flat: ArrayLike<number>) => {
    const out: number[][] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) out.push(pt(flat[i], flat[i + 1]));
    return out;
  };
  const annots = (await page.getAnnotations({ intent: "display" })) as PdfAnnot[];

  // existing strokes by fingerprint, for the round trip — and so importing
  // the same PDF again doesn't add its ink a second time
  const own = new Map<string, Stroke>();
  for (const s of p.strokes) own.set(strokeHash(s.points), s);
  const push = (s: Stroke) => {
    const h = strokeHash(s.points);
    if (own.has(h)) {
      res.unchanged++;
      return;
    }
    own.set(h, s);
    res.strokes.push(s);
  };
  const hasText = (t: TextBox) =>
    (p.texts || []).some((o) => o.text === t.text && Math.abs(o.x - t.x) < 3 && Math.abs(o.y - t.y) < 3);

  for (const a of annots) {
    if (a.hidden) continue;
    const t = a.annotationType;
    const color = toHex(a.color);
    const width = Math.max(0.5, (a.borderStyle?.width ?? 1) * scale);
    const contents = a.contentsObj?.str || "";
    const add = (points: number[][], extra: Partial<Stroke> = {}) => {
      if (!points.length) return;
      push({ tool: "pen", kind: "poly", color, size: width, ps: 0, points, ...extra });
    };
    switch (t) {
      case T.INK: {
        res.found = true;
        const lists = (a.inkLists || []).map(ptsOf);
        let tool: Stroke["tool"] = "pen";
        if (contents.startsWith(OWN_PREFIX)) {
          // one of ours: unchanged → skip, moved → replace the original
          const [, kind, hash] = contents.split(":");
          if (kind === "h") tool = "highlighter";
          const orig = own.get(hash);
          const pts = lists.flat();
          if (orig && pts.length) {
            const A = bboxOf(orig.points),
              B = bboxOf(pts);
            const tol = 2 + orig.size;
            if (
              Math.abs(A.x0 - B.x0) < tol &&
              Math.abs(A.y0 - B.y0) < tol &&
              Math.abs(A.x1 - B.x1) < tol &&
              Math.abs(A.y1 - B.y1) < tol
            ) {
              res.unchanged++;
              continue;
            }
            // moved: bring it back with its original look, shifted
            const dx = B.x0 - A.x0,
              dy = B.y0 - A.y0;
            res.replaced.push(orig);
            const { cid: _tags, ...look } = orig; // tags stay with the old position
            res.moved.push({
              ...look,
              points: orig.points.map((q) => [q[0] + dx, q[1] + dy, q[2] ?? 0.5]),
            });
            continue;
          }
        }
        for (const pts of lists) {
          if (tool === "highlighter") add(pts, { tool, kind: undefined, ps: undefined });
          else add(pts);
        }
        break;
      }
      case T.HIGHLIGHT:
      case T.UNDERLINE:
      case T.SQUIGGLY:
      case T.STRIKEOUT: {
        res.found = true;
        const corners = ptsOf(a.quadPoints || []);
        for (let i = 0; i + 3 < corners.length; i += 4) {
          // top-left, top-right, bottom-left, bottom-right in PDF space
          const [tl, tr, bl] = corners.slice(i, i + 3);
          const h = Math.abs(bl[1] - tl[1]) || Math.abs(bl[0] - tl[0]);
          if (t === T.HIGHLIGHT) {
            const my = (tl[1] + bl[1]) / 2;
            push({
              tool: "highlighter",
              color: a.color ? color : "#ffe066",
              size: Math.max(4, h),
              points: [
                [tl[0], my, 0.5],
                [tr[0], my, 0.5],
              ],
            });
          } else {
            const y = t === T.STRIKEOUT ? (tl[1] + bl[1]) / 2 : bl[1] - h * 0.05;
            add(
              [
                [tl[0], y, 0.5],
                [tr[0], y, 0.5],
              ],
              { size: Math.max(1, h * 0.07) }
            );
          }
        }
        break;
      }
      case T.POLYLINE:
      case T.POLYGON: {
        res.found = true;
        const pts = ptsOf(a.vertices || []);
        if (t === T.POLYGON && pts.length > 2) pts.push(pts[0].slice());
        add(pts);
        break;
      }
      case T.SQUARE:
      case T.CIRCLE: {
        res.found = true;
        if (!a.rect) break;
        // the rect includes the border; draw on its centre line
        const half = (a.borderStyle?.width ?? 1) / 2;
        const [x0, y0, x1, y1] = a.rect;
        const L = x0 + half,
          R = x1 - half,
          B = y0 + half,
          Tp = y1 - half;
        if (t === T.SQUARE) add([pt(L, Tp), pt(R, Tp), pt(R, B), pt(L, B), pt(L, Tp)]);
        else {
          const cx = (L + R) / 2,
            cy = (B + Tp) / 2,
            rx = (R - L) / 2,
            ry = (Tp - B) / 2;
          const pts: number[][] = [];
          for (let i = 0; i <= 48; i++) {
            const th = (i / 48) * Math.PI * 2;
            pts.push(pt(cx + rx * Math.cos(th), cy + ry * Math.sin(th)));
          }
          add(pts);
        }
        break;
      }
      case T.LINE:
        // pdf.js reports the line's end points sorted (as a rectangle),
        // which loses its direction — a diagonal could come back mirrored.
        res.found = true;
        res.skipped++;
        break;
      case T.FREETEXT: {
        res.found = true;
        const text = contents.trim();
        if (!text || !a.rect) break;
        const [x0, , x1, y1] = a.rect;
        const tl = pt(x0, y1),
          tr = pt(x1, y1);
        const da = a.defaultAppearanceData || {};
        const tb: TextBox = {
          id: uid(),
          x: Math.min(tl[0], tr[0]),
          y: tl[1],
          w: Math.max(40, Math.abs(tr[0] - tl[0])),
          size: Math.max(8, (da.fontSize || 12) * scale),
          color: toHex(da.fontColor, "#111111"),
          text,
        };
        if (hasText(tb)) res.unchanged++;
        else res.texts.push(tb);
        break;
      }
      default:
        // links, form fields, sticky notes, stamps… are left in the PDF
        if (t !== 2 && t !== 16 && t !== 20) res.skipped++;
    }
  }
  return res;
}

// ---- export -----------------------------------------------------------------

// SVG path ("M x y L x y Q cx cy x y", absolute, as produced by ink.ts) in
// page pixels → PDF path operators in page points (origin bottom-left).
function svgToPdfOps(d: string, scale: number, H: number): string {
  const tok = d.trim().split(/\s+/);
  const out: string[] = [];
  let cx = 0,
    cy = 0;
  const X = (v: number) => (v * scale).toFixed(2);
  const Y = (v: number) => (H - v * scale).toFixed(2);
  for (let i = 0; i < tok.length; ) {
    const c = tok[i++];
    if (c === "M" || c === "L") {
      const x = +tok[i++],
        y = +tok[i++];
      out.push(`${X(x)} ${Y(y)} ${c === "M" ? "m" : "l"}`);
      cx = x;
      cy = y;
    } else if (c === "Q") {
      const qx = +tok[i++],
        qy = +tok[i++],
        x = +tok[i++],
        y = +tok[i++];
      // quadratic → cubic
      const c1x = cx + (2 / 3) * (qx - cx),
        c1y = cy + (2 / 3) * (qy - cy);
      const c2x = x + (2 / 3) * (qx - x),
        c2y = y + (2 / 3) * (qy - y);
      out.push(`${X(c1x)} ${Y(c1y)} ${X(c2x)} ${Y(c2y)} ${X(x)} ${Y(y)} c`);
      cx = x;
      cy = y;
    } else {
      // unknown token: skip it
    }
  }
  return out.join("\n");
}

function rgbOp(hex: string) {
  return hexToRgb01(hex)
    .map((v) => v.toFixed(3))
    .join(" ");
}

// Add the page's visible strokes to `page` (a pdf-lib PDFPage) as Ink
// annotations. `scale` = PDF points per page pixel.
export function addInkAnnots(out: PDFDocument, page: PDFPage, p: Page, scale: number) {
  const ctx = out.context;
  const H = page.getHeight();
  const hidden = hiddenLayers(p);
  for (const s of p.strokes) {
    if (!s.points.length || !strokeVisible(hidden, s)) continue;
    const hl = s.tool === "highlighter";
    // appearance: the same pieces the flattened export draws
    const ops: string[] = ["q", "1 J", "1 j"];
    let maxW = s.size;
    if (hl || s.kind === "poly") {
      ops.push(`${rgbOp(s.color)} RG`, `${Math.max(0.4, s.size * scale).toFixed(2)} w`);
      ops.push(svgToPdfOps(polylinePath(s.points.length > 1 ? s.points : [s.points[0], [s.points[0][0] + 0.01, s.points[0][1]]]), scale, H), "S");
    } else {
      const pencil = s.pen === "pencil";
      for (const run of penPathRuns(s.points, s.size, penOpts(s.ps ?? 1, s.pen ?? "ballpoint"))) {
        maxW = Math.max(maxW, run.w);
        const col = pencil ? pencilFlatColor(s.color, run.lvl) : s.color;
        ops.push(`${rgbOp(col)} RG`, `${Math.max(0.3, run.w * scale).toFixed(2)} w`);
        ops.push(svgToPdfOps(run.d, scale, H), "S");
      }
    }
    ops.push("Q");
    const bb = bboxOf(s.points);
    const pad = maxW * scale + 1;
    const rect = [bb.x0 * scale - pad, H - bb.y1 * scale - pad, bb.x1 * scale + pad, H - bb.y0 * scale + pad].map((v) =>
      +v.toFixed(2)
    );
    const ink: number[] = [];
    for (const q of s.points) ink.push(+(q[0] * scale).toFixed(2), +(H - q[1] * scale).toFixed(2));
    if (ink.length === 2) ink.push(ink[0] + 0.01, ink[1]);

    const resources: Record<string, Record<string, Record<string, string | number>>> = {};
    if (hl) {
      ops.splice(1, 0, "/GS0 gs");
      resources.ExtGState = { GS0: { Type: "ExtGState", CA: 0.33 } };
    }
    const ap = ctx.flateStream(ops.join("\n"), {
      Type: "XObject",
      Subtype: "Form",
      BBox: rect,
      Resources: resources,
    });
    const apRef = ctx.register(ap);
    const width = (hl || s.kind === "poly" ? s.size : s.size * 0.9) * scale;
    const annot = ctx.obj({
      Type: "Annot",
      Subtype: "Ink",
      Rect: rect,
      InkList: [ink],
      C: hexToRgb01(s.color),
      CA: hl ? 0.33 : 1,
      BS: { Type: "Border", W: +Math.max(0.3, width).toFixed(2), S: "S" },
      F: 4, // print
      T: PDFHexString.fromText("InkPages"),
      Contents: PDFString.of(`${OWN_PREFIX}${hl ? "h" : "p"}:${strokeHash(s.points)}`),
      NM: PDFString.of("ip-" + uid()),
      AP: { N: apRef },
      P: page.ref,
    });
    page.node.addAnnot(ctx.register(annot));
  }
}

// Remove the annotations we convert from a copied page (used when the
// notebook already holds them as strokes, so they'd otherwise appear twice).
export function stripConvertedAnnots(page: PDFPage) {
  const annots = page.node.Annots();
  if (!annots) return;
  const ctx = page.doc.context;
  for (let i = annots.size() - 1; i >= 0; i--) {
    const d = ctx.lookup(annots.get(i));
    if (!(d instanceof PDFDict)) continue;
    const st = d.get(PDFName.of("Subtype"));
    if (st instanceof PDFName && CONVERTED_SUBTYPES.has(st.decodeText())) annots.remove(i);
  }
}
